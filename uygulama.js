'use strict';
{
const SURUM = '20270102133720';   // surum.sh yazar, elle değiştirmeyin
const CINEMETA = 'https://v3-cinemeta.strem.io';
const GUN_IYELIK = ['pazarı', 'pazartesisi', 'salısı', 'çarşambası', 'perşembesi', 'cuması', 'cumartesisi'];
const GUNLER = ['pazar', 'pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi'];
const TURLER = { Drama: 'Dram', Comedy: 'Komedi', Action: 'Aksiyon', Adventure: 'Macera', Animation: 'Animasyon', Crime: 'Suç',
  Documentary: 'Belgesel', Family: 'Aile', Fantasy: 'Fantastik', History: 'Tarih', Horror: 'Korku', Music: 'Müzik', Musical: 'Müzikal',
  Mystery: 'Gizem', Romance: 'Romantik', 'Sci-Fi': 'Bilim kurgu', 'Science Fiction': 'Bilim kurgu', Short: 'Kısa film', Sport: 'Spor',
  Thriller: 'Gerilim', War: 'Savaş', Western: 'Kovboy', Biography: 'Biyografi', 'Film-Noir': 'Kara film' };

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const icerik = $('#icerik'), pencere = $('#pencere');
const yazar = {
  oku(k) { try { return localStorage.getItem(k); } catch { return null; } },
  yaz(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* gizli sekme */ } }
};

// Bu telefonda girilmiş kulüpler: [{ id, tip, ad, davet, token }]. Her kulüpte ayrı üyelik vardır.
let kulupler; try { kulupler = JSON.parse(yazar.oku('fk_kulupler')); } catch { /* bozuk kayıt yok sayılır */ }
if (!Array.isArray(kulupler)) kulupler = yazar.oku('fk_token') ? [{ id: 1, tip: 'film', ad: 'Film Kulübü', token: yazar.oku('fk_token') }] : [];
let aktif = +new URLSearchParams(location.search).get('k') || +yazar.oku('fk_aktif');   // ?k= bildirimden gelir
if (!kulupler.some(k => k.id === aktif)) aktif = kulupler[0]?.id || 1;
let token = kulupler.find(k => k.id === aktif)?.token || null;
const onbellek = new Map();   // öteki kulüplerin son durumu
const ozel = (k, id = aktif) => id > 1 ? `${k}_${id}` : k;   // kulübe özel kayıt adı
function kulupleriYaz() {
  yazar.yaz('fk_kulupler', kulupler.length ? JSON.stringify(kulupler) : null); yazar.yaz('fk_aktif', aktif); yazar.yaz('fk_token', token);
}
let D = null;            // sunucudan gelen son durum
let saatFarki = 0;       // telefon saati yanlış olsa da geri sayım doğru kalsın
let arama = { q: '', sonuc: null, hata: '' };
let siralama = 'yeni';

// ---------- Sunucu ----------

async function cagir(ad, veri) {
  let y;
  try {
    y = await fetch(`${AYAR.supabaseAdresi.replace(/\/+$/, '')}/rest/v1/rpc/${ad}`, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', apikey: AYAR.supabaseAnahtari },
      body: JSON.stringify(veri)
    });
  } catch { throw new Error('Bağlantı kurulamadı. İnternetini kontrol edip yeniden dene.'); }
  const g = await y.text();
  let j = null;
  try { j = g ? JSON.parse(g) : null; } catch { /* aşağıda ele alınıyor */ }
  if (y.ok) return j;
  if (j?.message === 'OTURUM_YOK') { oturumuKapat(veri.p_token); throw new Error('Oturumun kapanmış, yeniden giriş yap.'); }
  // P0001: veritabanındaki kuralların kendi Türkçe iletileri
  throw new Error(j?.code === 'P0001' ? j.message : 'Sunucu yanıt vermedi. Biraz sonra yeniden dene.');
}

function durumAl(yeni) {
  saatFarki = new Date(yeni.simdi) - Date.now();
  const once = D && JSON.stringify({ ...D, simdi: 0 });
  D = yeni;
  const k = kulupler.find(x => x.id === aktif), { ad, davet, tip } = D.kulup;
  if (k && (k.ad !== ad || k.davet !== davet || k.tip !== tip)) { Object.assign(k, { ad, davet, tip }); kulupleriYaz(); }
  return once !== JSON.stringify({ ...D, simdi: 0 });
}

const islem = async (ad, veri) => { const t = token, y = await cagir(ad, { p_token: t, ...veri }); if (t === token) { durumAl(y); ciz(); } };

let cizimBekliyor = false;
async function yenile() {
  if (!token) return;
  const t = token, y = await cagir('fk_durum', { p_token: t });
  if (t !== token) return;   // bu arada öteki kulübe geçildi
  const degisti = durumAl(y);
  bildirimEsle();
  if (!degisti) return;
  okunmamisCiz();   // mesaj yazılırken sayfa yeniden çizilmese de işaretler güncellensin
  if (document.activeElement?.dataset.mesaj) cizimBekliyor = true;   // mesaj yazılırken klavye kapanmasın
  else ciz();
}

// Öteki kulüpte yenilik varsa geçiş düğmesinde görünsün
async function digerleriYenile() {
  for (const k of kulupler.filter(x => x.id !== aktif)) {
    try { onbellek.set(k.id, await cagir('fk_durum', { p_token: k.token })); } catch { /* sonra yeniden bakılır */ }
  }
  gecisIsaretle();
}

function kulupSec(id) {
  const k = kulupler.find(x => x.id === id);
  if (!k || id === aktif && D) return;
  if (D) onbellek.set(aktif, D);
  aktif = id; token = k.token; D = onbellek.get(id) || null;
  arama = { q: '', sonuc: null, hata: '' }; siralama = 'yeni'; sonSayfa = '';
  kulupleriYaz();
  if (pencere.open) pencere.close();
  history.replaceState(null, '', location.pathname + '#hafta');
  if (D) ciz(); else icerik.innerHTML = '<p class="bekle">Yükleniyor</p>';
  baslaKulup();
}

// Geçersiz kalan oturum hangi kulübünse yalnızca o kapanır
function oturumuKapat(t = token) {
  kulupler = kulupler.filter(k => k.token !== t);
  if (t !== token) { kulupleriYaz(); if (D) ciz(); return; }
  token = null; D = null; onbellek.delete(aktif); sohbetler.clear();
  if (pencere.open) pencere.close();
  if (kulupler.length) return kulupSec(kulupler[0].id);
  abonelik = null; eslenen.clear(); kayitOkundu = false; aktif = 1; kulupleriYaz();
  girisCiz();
}

let bildirimSuresi;
function bildir(t) {
  const b = $('#bildirim');
  // Açık <dialog> sayfanın üstünde kalır; ileti içine taşınır. Popover olması, pencere kaydırılmışken de ekranın altında durmasını sağlar.
  b.classList.remove('acik');
  (pencere.open && !pencere.classList.contains('gidiyor') ? pencere : document.body).append(b);
  b.textContent = t;
  if (b.showPopover) { b.popover = 'manual'; if (b.matches(':popover-open')) b.hidePopover(); b.showPopover(); b.offsetWidth; }
  b.classList.add('acik');
  clearTimeout(bildirimSuresi);
  bildirimSuresi = setTimeout(() => b.classList.remove('acik'), 3800);
}

// Değeri değişen küçük şeyler (oy sayısı, puan, sayaç) bir an yaylanır
const kipir = e => { if (e?.animate && !azHareket()) e.animate([{ transform: 'scale(.86)' }, { transform: 'scale(1.1)', offset: .55 }, { transform: 'none' }], { duration: 340, easing: 'ease-out' }); };

async function dugmeyle(dugme, is) {
  if (dugme) dugme.disabled = true;
  try { await is(); } catch (e) { bildir(e.message); } finally { if (dugme) dugme.disabled = false; }
}

// ---------- Dalgalar ----------

// Oy verilince haktan bir damla düğmeye akar, düğmeden turuncu bir halka yalnızca o satıra yayılır; geri alınınca damla yerine döner
function oyDalgasi(id, ver) {
  const d = icerik.querySelector(`.oy[data-id="${id}"]`), satir = d?.closest('li');
  if (!satir) return;
  const nokta = icerik.querySelectorAll('.hak i')[icerik.querySelectorAll('.hak i.var').length - (ver ? 0 : 1)];
  if (azHareket()) return;
  const yer = e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2 + scrollX, y: r.top + r.height / 2 + scrollY }; };
  const halka = () => {
    if (!d.isConnected) return;
    kipir(d);
    const r = satir.getBoundingClientRect(), k = d.getBoundingClientRect(), x = k.left + k.width / 2 - r.left, y = k.top + k.height / 2 - r.top;
    const cap = 2.3 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)), kutu = document.createElement('span'), h = document.createElement('i');
    kutu.className = 'oy-dalga'; kutu.setAttribute('aria-hidden', 'true'); h.style.cssText = `left:${x - cap / 2}px;top:${y - cap / 2}px;width:${cap}px;height:${cap}px`;
    kutu.append(h); satir.append(kutu);
    h.animate([{ transform: 'scale(.12)', opacity: 1 }, { opacity: .9, offset: .45 }, { transform: 'scale(1)', opacity: 0 }], { duration: 720, easing: 'cubic-bezier(.2, .6, .35, 1)', fill: 'forwards' }).onfinish = () => kutu.remove();
  };
  if (!nokta) { if (ver) halka(); else kipir(d); return; }
  const A = yer(ver ? nokta : d), B = yer(ver ? d : nokta), damla = document.createElement('i');
  damla.className = 'oy-damla'; damla.setAttribute('aria-hidden', 'true'); document.body.append(damla);
  // Yay çizerek gider; hızlandıkça uzar, varınca toparlanır
  const orta = { x: Math.max(A.x, B.x) + 26, y: (A.y + B.y) / 2 }, kare = [], N = 22;
  const nerede = t => ({ x: (1 - t) ** 2 * A.x + 2 * t * (1 - t) * orta.x + t * t * B.x, y: (1 - t) ** 2 * A.y + 2 * t * (1 - t) * orta.y + t * t * B.y });
  for (let i = 0; i <= N; i++) {
    const t = i / N, e = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2, p = nerede(e), q = nerede(Math.min(1, e + .01)), o = nerede(Math.max(0, e - .01));
    const uza = 1 + Math.min(1.1, Math.sin(t * Math.PI) ** 2 * Math.hypot(B.x - A.x, B.y - A.y) / 220);
    kare.push({ transform: `translate(${p.x - 7}px, ${p.y - 7}px) rotate(${Math.atan2(q.y - o.y, q.x - o.x)}rad) scale(${uza}, ${1 / Math.sqrt(uza)})` });
  }
  const sure = Math.min(560, 340 + Math.hypot(B.x - A.x, B.y - A.y) * .35);
  if (!ver) { nokta.animate([{ opacity: 0 }, { opacity: 0 }], { duration: sure }); kipir(d); }
  damla.animate(kare, { duration: sure, easing: 'linear' }).onfinish = () => { damla.remove(); if (ver) halka(); else kipir(nokta); };
}

// Oylama bitip yeni film ya da kitap seçilince, onu ilk gören üyeye bir kez: ekranın ortasından afişin renklerinde bir halka açılır, seçilen arkasından çıkar
let acilis = null;
function kazananAcilisi() {
  if (!D || acilis) return;
  const ad = ozel('fk_kazanan'), once = yazar.oku(ad), simdi = D.haftanin?.id || 'yok';
  if (once === simdi) return;
  // İlk kez bakılıyorsa ya da hareket istenmiyorsa yalnızca not edilir
  if (!once || simdi === 'yok' || azHareket()) { yazar.yaz(ad, simdi); return; }
  if (sayfa() !== 'hafta' || pencere.open || document.hidden || document.activeElement?.matches?.('input, textarea')) return;   // uygun olunca oynar
  yazar.yaz(ad, simdi);
  const h = D.haftanin, adres = kapakUrl(h.imdb, h.film, 'medium'), ekran = document.createElement('div');
  ekran.className = 'acilis'; ekran.setAttribute('aria-hidden', 'true');
  ekran.innerHTML = `<div class="acilis-ortu"><p>${ik(sz('bilet', 'kitap'))}<b>${esc(secilenAdi())}</b><span>belli oldu</span></p></div><div class="acilis-halka"><i></i></div>`;
  if (adres) ekran.style.setProperty('--renk', `url("${adres}")`);
  document.body.append(ekran); scrollTo(0, 0);
  const bu = acilis = { ekran }, sil = () => { ekran.remove(); if (acilis === bu) acilis = null; };
  const yazi = ekran.querySelector('p');
  yazi.animate([{ opacity: 0, transform: 'translateY(10px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3, 1.3, .4, 1)' });
  let acildi = false;
  const ac = () => {
    if (acildi) return;
    acildi = true;
    const W = innerWidth, H = innerHeight, son = Math.hypot(W / 2, H * .6) + 190, s = { duration: 1150, easing: 'cubic-bezier(.45, .05, .5, 1)', fill: 'forwards' };
    ekran.classList.add('acik');
    yazi.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.12)' }], { duration: 200, fill: 'forwards' });
    ekran.animate([{ '--yaricap': '0px' }, { '--yaricap': son + 'px' }], s).onfinish = sil;
    const afis_ = icerik.querySelector('.film-ust .afis');
    afis_?.animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'scale(.8)', opacity: 0, offset: .2 }, { transform: 'scale(1.05)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 950, easing: 'ease-out' });
  };
  ekran.addEventListener('pointerdown', ac);   // dokunan beklemez
  const resim = new Image(), hazir = new Promise(r => { resim.onload = resim.onerror = r; if (adres) resim.src = adres; else r(); });
  Promise.all([new Promise(r => setTimeout(r, 1150)), Promise.race([hazir, new Promise(r => setTimeout(r, 2500))])]).then(ac);
}

// ---------- Ortak parçalar ----------

const kitapMi = () => D?.kulup.tip === 'kitap';
const sz = (film, kitap) => kitapMi() ? kitap : film;   // iki kulübün farklı sözcükleri
const gunKodu = z => new Date(z).toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });   // 2027-01-15
const secilenAdi = () => `${{ hafta: 'Haftanın', ay: 'Ayın' }[D.kulup.donem] || 'Kulübün'} ${sz('filmi', 'kitabı')}`;
const kucuk = s => s.toLocaleLowerCase('tr');
const filmAdi = f => f.trAd || f.ad;
const yapan = f => f.yonetmen || f.yazar;
const fotolar = new Map();   // telefonla çekilmiş kapaklar, bir kez indirilir
// Open Library kapakları iki kez archive.org'a yönlendirir, telefonda çok geç gelir ya da hiç gelmez.
// Ücretsiz görsel sunucusu wsrv.nl bunları küçültüp hazır tutar; o yanıt vermezse özgün adres denenir.
const olKapak = /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg$/;
const kapakUrl = (id, f, boy) => !f.kapak && !f.kapakVeri && bulunanKapak(id) || (/^tt/.test(id) ? `https://images.metahub.space/poster/${boy}/${id}/img`
  : f.kapak === 'foto' ? fotolar.get(id) || '' : f.kapakVeri || (olKapak.test(f.kapak) ? `https://wsrv.nl/?url=${f.kapak.slice(8).replace('-M.', boy === 'medium' ? '-L.' : '-M.')}&w=${boy === 'medium' ? 480 : 240}&output=webp` : f.kapak) || '');
const afis = (id, f, boy = 'small') => {
  const u = kapakUrl(id, f, boy), bekleyen = f.kapak === 'foto' && !u, aranacak = !u && !/^tt/.test(id) && id && f.yazar;
  // Büyük kapak geç gelebilir; o gelene kadar küçüğü görünür
  const ol = !f.kapakVeri && olKapak.test(f.kapak), once = (ol && boy === 'medium' ? ` style="background:url('${esc(kapakUrl(id, f))}') center/cover"` : '') + (ol ? ` data-yedek="${esc(f.kapak)}"` : '');
  return `<span class="afis"><span>${esc(filmAdi(f))}</span>${u ? `<img src="${esc(u)}"${once} alt="" loading="lazy" decoding="async">` : bekleyen ? `<i data-foto="${esc(id)}"></i>` : aranacak ? `<i data-bul="${esc(id)}"></i>` : ''}</span>`;
};

// Kataloglarda kapağı ya da Türkçe açıklaması olmayan kitabın eksiğini sunucu geniş aramayla bulur; önceden önerilmişse kaydına da yazar.
// Bulunamayan bir hafta sonra yeniden aranır, böylece aylık arama hakkı boşa harcanmaz.
let eksikler_; const eksikler = () => { try { return eksikler_ ??= JSON.parse(yazar.oku('fk_eksikler')) || {}; } catch { return eksikler_ = {}; } };
const bulunanKapak = id => eksikler()[id]?.k || '';
const ozetTamam = f => !!f.ozet && KITAP.turkce(f.ozet);
const araniyor = new Map();
function eksikBul(id, f) {
  const v = eksikler()[id];
  if (v && ((f.kapak || v.k) && (ozetTamam(f) || v.o && KITAP.turkce(v.o)) || Date.now() - v.t < 7 * 864e5)) return Promise.resolve(v);
  if (!araniyor.has(id)) araniyor.set(id, (async () => {
    try {
      const { kapak, ozet } = await sunucuIsi({ kapak: { id, ad: f.ad, yazar: f.yazar, isbn: f.isbn } });
      if (kapak == null || ozet == null) return { k: kapak || '', o: '' };
      eksikler()[id] = { k: kapak === 'foto' ? '' : kapak, o: ozet, t: Date.now() }; yazar.yaz('fk_eksikler', JSON.stringify(eksikler()));
      return eksikler()[id];
    } catch { return { k: '', o: '' }; } finally { araniyor.delete(id); }
  })());
  return araniyor.get(id);
}
function ozetGoster(metin) {
  const eski = pencere.querySelector('.ozet');
  if (metin && eski) eski.textContent = metin; else if (metin) pencere.querySelector('.kunyeli')?.insertAdjacentHTML('afterend', `<p class="ozet">${esc(metin)}</p>`);
}
function kapakGoster(id, u) {
  for (const x of document.querySelectorAll(`[data-bul="${id}"]`)) { const r = new Image(); r.alt = ''; r.src = u; x.replaceWith(r); }
}
async function kapaklariBul() {
  for (const a of [D.haftanin, ...D.adaylar, ...D.izlenenler]) {
    if (!a || !document.querySelector(`[data-bul="${a.imdb}"]`)) continue;
    const { k: u } = await eksikBul(a.imdb, a.film);
    if (u) { kapakGoster(a.imdb, u); if (a.imdb === D?.haftanin?.imdb) gorunumUygula(); }   // zemin yalnız seçilenin kapağını kullanır
  }
}
async function fotolariGetir() {
  for (const id of new Set([...document.querySelectorAll('[data-foto]')].map(x => x.dataset.foto))) {
    if (!fotolar.has(id)) { fotolar.set(id, ''); const v = await cagir('fk_kapak', { p_token: token, p_id: id }).catch(() => ''); if (v) fotolar.set(id, v); else { fotolar.delete(id); continue; } }
    if (!fotolar.get(id)) continue;
    for (const x of document.querySelectorAll(`[data-foto="${id}"]`)) { const r = new Image(); r.alt = ''; r.src = fotolar.get(id); x.replaceWith(r); }
    if (id === D?.haftanin?.imdb) gorunumUygula();
  }
}
// Filmde IMDb, kitapta Goodreads; kitap 1000Kitap ya da idefix linkiyle eklendiyse o sayfa
function kaynakLink(id, f) {
  const film = /^tt/.test(id), site = film ? 'IMDb' : { '1000kitap.com': '1000Kitap', 'idefix.com': 'idefix' }[f.link && new URL(f.link).hostname.replace('www.', '')] || 'Goodreads';
  const url = film ? `https://www.imdb.com/title/${id}/` : f.link || `https://www.goodreads.com/search?q=${encodeURIComponent(`${f.ad} ${f.yazar || ''}`)}`;
  const p = f.imdbPuan?.replace('.', ',');
  return `<a class="imdb" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(filmAdi(f))} ${site} sayfası${p ? `, puanı ${esc(p)}` : ''}">${site}${p ? ` <b>${esc(p)}</b>` : ''}</a>`;
}
const kunye = f => [f.yil, f.sure, f.tur, f.sayfa && `${f.sayfa} sayfa`, f.yayinevi].filter(Boolean).map(esc).join(', ');
const basHarf = ad => [...ad.trim().split(/\s+/)].slice(0, 2).map(x => [...x][0]).join('').toLocaleUpperCase('tr');
const ik = ad => `<svg class="ik" aria-hidden="true"><use href="#i-${ad}"/></svg>`;
const kisi = (ad, dolu) => `<span class="kisi ${dolu ? 'dolu' : ''}" aria-hidden="true">${esc(basHarf(ad))}</span>`;
const KISA = { film: 'Film', kitap: 'Kitap' };
const gecis = () => kulupler.length < 2 ? '' : camKutu('kulup', 'seg gecis', 'Kulüp', kulupler.map(k =>
  `<button type="button" data-is="kulup" data-id="${k.id}" aria-pressed="${k.id === aktif}">${ik(k.tip === 'kitap' ? 'kitap' : 'bilet')}<span>${esc(kulupler.filter(x => x.tip === k.tip).length > 1 ? k.ad : KISA[k.tip])}</span></button>`), kulupler.findIndex(k => k.id === aktif));
const baslik = (simge, ad, alt) => `${gecis()}<header class="kart bas"><span class="yuvarlak">${ik(simge)}</span><div><h1>${esc(ad)}</h1><p>${alt}</p></div>
  <button class="yuvarlak" type="button" data-is="profil" aria-label="Profil, davet ve görünüm">${esc(basHarf(D.ben.ad))}</button></header>`;
const sayi = n => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
// Saate gelen bulunma eki: 21.00'de, 19.00'da, 23.00'te
const SAAT_EKI = 'da de de te te te da de de da da de de te te te da de de da de de de te'.split(' ');
const saatYaz = s => String(s).padStart(2, '0') + '.00';
const kapanisYazi = () => {   // elle seçilen dönemde tarih boş olabilir; çağıran önce D.kapanis'e bakar
  if (new Date(D.kapanis) - Date.now() - saatFarki > 7 * 864e5) {   // uzak kapanışta gün adı yetmez
    const t = new Date(D.kapanis), s = +t.toLocaleString('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit' });
    return `${t.toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long' })} ${saatYaz(s)}'${SAAT_EKI[s]}`;
  }
  const p = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(D.kapanis));
  const al = t => p.find(x => x.type === t).value;
  return `${al('weekday').toLocaleLowerCase('tr')} ${al('hour')}.${al('minute')}'${SAAT_EKI[+al('hour') % 24]}`;
};
function kalanYazi() {
  const dk = Math.max(0, Math.floor((new Date(D.kapanis) - Date.now() - saatFarki) / 60000));
  const g = Math.floor(dk / 1440), s = Math.floor(dk % 1440 / 60);
  if (g) return `${g} gün${s ? ` ${s} saat` : ''}`;
  return s ? `${s} saat ${dk % 60} dakika` : `${dk} dakika`;
}

function puanListesi(f) {
  if (!f.puanlar) return '';
  const eksik = D.kulup.esik - f.puanlar.length;
  return `${f.ortalama != null
      ? `<p class="soluk kucuk-yazi">Kulüp ortalaması</p><p class="buyuk">${sayi(f.ortalama)}</p>`
      : `<p class="soluk">Ortalama, ${eksik} kişi daha puan verince görünür.</p>`}
    <ul class="puanlar">${f.puanlar.map(p =>
      `<li><span class="kisi dolu">${p.puan}</span><b>${esc(p.ad)}${p.ben ? ' (sen)' : ''}</b>${p.yorum ? `<p>${esc(p.yorum)}</p>` : ''}</li>`).join('')}</ul>`;
}

// ---------- Sayfalar ----------

function haftaCiz() {
  const h = D.haftanin, n = D.adaylar.length;
  const bas = baslik(sz('bilet', 'kitap'), D.kulup.ad, h ? secilenAdi() : sz('İlk film henüz seçilmedi', 'İlk kitap henüz seçilmedi'));
  const siradaki = `<section class="kart siradaki"><div><h2>${sz('Sıradaki film', 'Sıradaki kitap')}</h2>${D.kapanis ? `<p class="soluk kucuk-yazi" style="margin-top:4px">${kapanisYazi().replace(/^./, c => c.toLocaleUpperCase('tr'))} belli oluyor</p>
      <p class="buyuk" data-kalan>${kalanYazi()}</p>` : `<p class="soluk" style="margin-top:4px">${D.ben.yonetici ? 'Oylama açık. Ne zaman biteceğini sen seçeceksin.' : 'Oylama açık. Biteceği tarih henüz seçilmedi.'}</p>`}</div>
    ${n ? `<div class="mini" aria-hidden="true">${D.adaylar.slice(0, 3).map(a => afis(a.imdb, a.film)).join('')}</div>` : '<span></span>'}
    ${D.kapanis || !D.ben.yonetici ? '' : '<button class="d" data-is="tarih-sec">Bitiş tarihini seç</button>'}
    <a class="d ikinci" href="${n ? '#adaylar' : '#oner'}">${n ? `${n} adayı gör, oy ver` : sz('Film öner', 'Kitap öner')}</a></section>`;
  if (!h) {
    return `<div class="sayfa">${bas}${bildirimDavetKarti()}<section class="kart"><h2 style="font-size:24px">${n ? sz('Kulübün ilk filmi seçiliyor', 'Kulübün ilk kitabı seçiliyor') : sz('İlk filmi sen öner', 'İlk kitabı sen öner')}</h2>
      <p class="soluk">${n ? `En çok oyu alan aday, ${kucuk(secilenAdi())} olacak.` : sz('Bir film öner, arkadaşların da önersin. Sonra birlikte oylayın.', 'Bir kitap öner, arkadaşların da önersin. Sonra birlikte oylayın.')}</p>
      ${n ? '' : `<div class="dugmeler"><a class="d" href="#oner">${ik('ara')}${sz('Film öner', 'Kitap öner')}</a></div>`}</section>${n ? siradaki : ''}</div>`;
  }
  const f = h.film, izledi = new Set(h.izleyen);
  const kisiler = [...h.izleyen, ...D.uyeler.map(u => u.ad).filter(a => !izledi.has(a))];
  return `<div class="sayfa">${bas}${bildirimDavetKarti()}<section class="kart">
      <div class="film-ust">${afis(h.imdb, f, 'medium')}
        <div><h2>${esc(filmAdi(f))}</h2>
          ${f.trAd ? `<p class="asil">${esc(f.ad)}</p>` : ''}
          <p>${kunye(f)}</p>${yapan(f) ? `<p>${esc(yapan(f))}</p>` : ''}
          <div class="film-alt">${kaynakLink(h.imdb, f)}<button class="metin" data-is="detay" data-id="${h.id}">${ik('bilgi')}Ayrıntılar</button></div></div></div>
      <div class="oyuk alinti">${kisi(h.oneren)}<div><b>${esc(h.oneren)} önerdi</b>${h.aciklama ? `<p>${esc(h.aciklama)}</p>` : ''}</div></div>
      <div class="izleme"><span>${izledi.size ? `${kisiler.length} kişiden ${izledi.size} kişi ${sz('izledi', 'bitirdi')}` : sz('Henüz kimse izlemedi', 'Henüz kimse bitirmedi')}</span></div>
      <ul class="kisiler">${kisiler.map(a => `<li title="${esc(a)}" aria-label="${esc(a)}${izledi.has(a) ? sz(' izledi', ' bitirdi') : sz(' henüz izlemedi', ' henüz bitirmedi')}">${kisi(a, izledi.has(a))}</li>`).join('')}</ul>
      <div class="dugmeler"><button class="d ${h.benim ? 'ikinci' : ''}" data-is="puan" data-id="${h.id}">${h.benim ? `Puanın ${h.benim.puan}, değiştir` : `${ik('tamam')}${sz('İzledim', 'Bitirdim')}, puan ver`}</button></div>
      ${h.benim ? '' : '<p class="alt-not">Puanlar ve yorumlar, sen puan verince açılır.</p>'}
    </section>
    ${sohbetKutusu(h.id, 'kart')}
    ${h.puanlar ? `<section class="kart">${puanListesi(h)}</section>` : ''}${siradaki}</div>`;
}

function adaylarCiz() {
  const hak = D.kulup.oySiniri, kalan = hak - D.adaylar.filter(a => a.oyum).length;
  return `<div class="sayfa">${baslik('oy', 'Adaylar', D.kapanis ? `Oylama ${kapanisYazi()} bitiyor` : 'Oylama açık, bitiş tarihi seçilmedi')}
    ${D.adaylar.length ? `<div class="kart hak"><span><b>${kalan > 0 ? `${kalan} oy hakkın kaldı` : 'Oylarını kullandın'}</b></span><div aria-hidden="true">${Array.from({ length: hak }, (_, i) => `<i class="${i < kalan ? 'var' : ''}"></i>`).join('')}</div></div>
    <ul class="kart liste">${D.adaylar.map(a => `<li>
      <button class="ac" data-is="detay" data-id="${a.id}" aria-label="${esc(filmAdi(a.film))} ayrıntıları">${afis(a.imdb, a.film)}</button>
      <div><button class="ac" data-is="detay" data-id="${a.id}"><h2>${esc(filmAdi(a.film))}</h2>
        <p class="soluk">${[a.film.yil, yapan(a.film)].filter(Boolean).map(esc).join(', ')}</p>
        <p class="not">${a.aciklama ? `${esc(a.oneren)}: ${esc(a.aciklama)}` : `${esc(a.oneren)} önerdi`}</p>
        ${a.kalan === 1 ? `<p><span class="etiket">${D.kulup.donem === 'hafta' ? 'Son haftası' : 'Son oylaması'}</span></p>` : ''}</button>${kaynakLink(a.imdb, a.film)}</div>
      <button class="oy" data-is="oy" data-id="${a.id}" aria-pressed="${a.oyum}" aria-label="${esc(filmAdi(a.film))}: ${a.oy} oy. ${a.oyum ? 'Oyunu geri al' : 'Oy ver'}"><b>${a.oy}</b>${a.oyum ? 'Oyladın' : 'Oy ver'}</button></li>`).join('')}</ul>`
    : `<section class="kart"><h2>Henüz aday yok</h2><p class="soluk">İlk öneriyi sen yap, arkadaşların oylasın.</p><div class="dugmeler"><a class="d" href="#oner">${ik('ara')}${sz('Film öner', 'Kitap öner')}</a></div></section>`}</div>`;
}

const SIRALAR = [['yeni', 'En yeni'], ['puan', 'En sevilen'], ['bekleyen', 'Puanlamadığım']];
function izlenenlerCiz() {
  const l = [...D.izlenenler];
  if (siralama === 'puan') l.sort((a, b) => (b.ortalama ?? -1) - (a.ortalama ?? -1));
  if (siralama === 'bekleyen') l.sort((a, b) => !!a.benim - !!b.benim);
  return `<div class="sayfa">${baslik('yildiz', sz('İzlenenler', 'Okunanlar'), l.length ? `${l.length} ${sz('film', 'kitap')}` : 'Kulübün arşivi')}
    ${l.length ? `${camKutu('sirala', 'seg', 'Sıralama', SIRALAR.map(([k, a]) => `<button type="button" data-is="sirala" data-k="${k}" aria-pressed="${siralama === k}"><span>${a}</span></button>`), SIRALAR.findIndex(([k]) => k === siralama))}
    <ul class="kart liste">${l.map(f => `<li>
      <button class="ac" data-is="detay" data-id="${f.id}" aria-label="${esc(filmAdi(f.film))} ayrıntıları">${afis(f.imdb, f.film)}</button>
      <button class="ac" data-is="detay" data-id="${f.id}"><h2>${esc(filmAdi(f.film))}</h2>
        <p class="soluk">${[f.film.yil, yapan(f.film)].filter(Boolean).map(esc).join(', ')}</p>
        <p>${f.izleyen.length} kişi puanladı${f.benim ? `, sen ${f.benim.puan}` : ''}</p></button>
      ${f.ortalama != null ? `<span class="orta" aria-label="Ortalama ${sayi(f.ortalama)}">${sayi(f.ortalama)}</span>` : f.benim ? '<span></span>' : `<button class="d kucuk" data-is="puan" data-id="${f.id}">Puanla</button>`}</li>`).join('')}</ul>`
    : `<section class="kart"><p class="soluk">${secilenAdi()} değiştikçe eskileri ortalama puanlarıyla burada birikir. ${sz('Geç izlediğin filmi', 'Geç bitirdiğin kitabı')} de buradan puanlayabilirsin.</p></section>`}</div>`;
}

function onerCiz() {
  const kalan = D.kulup.oneriSiniri - D.adaylar.filter(a => a.benimOnerim).length;
  return `<div class="sayfa">${baslik('ara', sz('Film öner', 'Kitap öner'), kalan > 0 ? `${kalan} öneri hakkın var` : 'Hakkın dolu, önce bir önerini geri çek')}
    <div class="arama ${arama.q ? 'dolu' : ''}"><div class="kart arama-kutu">${ik('buyutec')}<input id="ara" type="search" enterkeyhint="search" autocomplete="off" placeholder="${sz('Film ara, Türkçe adı da olur', 'Kitap, yazar ara ya da link yapıştır')}" aria-label="${sz('Film adı', 'Kitap adı, yazar ya da kitap linki')}" value="${esc(arama.q)}"></div>
      <button class="yuvarlak arama-sil ayrilan" type="button" data-is="ara-sil" aria-label="Aramayı temizle">${ik('kapat')}</button></div>
    <div id="sonuclar" aria-live="polite">${sonucCiz()}</div></div>`;
}

function sonucCiz() {
  const not = t => `<section class="kart"><p class="soluk">${t}</p></section>`;
  if (kitapMi()) return kitapSonucCiz(not);
  if (arama.hata) return not(esc(arama.hata));
  if (!arama.sonuc) return arama.q.trim().length > 1 ? not('Aranıyor') : not('Önermek istediğin filmi ara, afişine dokun ve nedenini bir cümleyle yaz.');
  if (!arama.sonuc.length) return not('Bu adla film bulunamadı. Özgün adını ya da daha kısa bir bölümünü dene.');
  const aday = new Set(D.adaylar.map(a => a.imdb));
  const secilen = new Set([D.haftanin, ...D.izlenenler].filter(Boolean).map(a => a.imdb));
  return `<section class="kart izgara">${arama.sonuc.map(m => `<button data-is="oner-ac" data-id="${esc(m.id)}">${afis(m.id, { ad: m.name })}<b>${esc(m.name)}</b><span class="soluk">${esc(m.releaseInfo)}</span>${
    aday.has(m.id) ? '<br><span class="etiket">Aday</span>' : secilen.has(m.id) ? '<br><span class="etiket">Seçildi</span>' : ''}</button>`).join('')}</section>`;
}

const GENIS_DURUM = { hata: 'Geniş arama şu an yanıt vermiyor. ', sinir: 'Geniş arama hakkın şimdilik doldu, yarın yeniden deneyebilirsin. ' };
function kitapSonucCiz(not) {
  const g = arama.genis, acik = !g && !arama.link;   // geniş arama henüz yapılmadı
  const n = arama.sonuc?.length || 0, altta = acik && (!n || n > 6);   // kısa listede üstteki düğme yeter
  const yardim = ilk => `<section class="kart"><h2>${ilk ? 'Aradığın kitap çıkmazsa' : 'Aradığın burada yok mu?'}</h2>
    ${ilk || !altta ? `<p class="soluk">${arama.sonuc?.length ? '' : GENIS_DURUM[g] || ''}Kitabın 1000Kitap, Goodreads ya da idefix'teki linkini yukarıdaki kutuya yapıştırabilir ya da kitabı elle ekleyebilirsin.</p>`
      : '<p class="soluk">Yeni çıkan kitaplar için Goodreads ve 1000Kitap\'a da bakılabilir.</p>'}
    <div class="dugmeler">${ilk || !altta ? '' : '<button class="d" data-is="kitap-genis">Daha geniş ara</button>'}<button class="d ikinci" data-is="kitap-elle">Elle ekle</button></div></section>`;
  if (g === 'suruyor' && !arama.sonuc?.length) return not('Kataloglarda çıkmadı, Goodreads ve 1000Kitap\'a bakılıyor');
  if (arama.hata) return not(esc(arama.hata)) + yardim();
  if (!arama.sonuc) return arama.link ? not('Kitap sayfası okunuyor') : arama.q.trim().length > 1 ? not('Aranıyor') : not('Önermek istediğin kitabı adıyla ya da yazarıyla ara, kapağına dokun.') + yardim(1);
  if (!arama.sonuc.length) return not('Bu adla kitap bulunamadı.') + yardim();
  // Liste uzun olabilir; düğme ve durum üstte de durur
  const ust = acik ? '<section class="kart genis-ust"><span>Listede yok mu?</span><button class="d kucuk" data-is="kitap-genis">Daha geniş ara</button></section>'
    : g === 'suruyor' ? not('Goodreads ve 1000Kitap\'a bakılıyor') : g === 'bos' ? not('Geniş aramada başka kitap çıkmadı.') : GENIS_DURUM[g] ? not(GENIS_DURUM[g]) : '';
  return ust + `<section class="kart izgara">${arama.sonuc.map((k, i) => { const v = kitapVar(k); return `<button data-is="kitap-ac" data-n="${i}">${afis(k.id, k)}<b>${esc(k.ad)}</b><span class="soluk">${esc(k.yazar)}</span>${
    v ? `<br><span class="etiket">${'oyum' in v ? 'Aday' : 'Seçildi'}</span>` : ''}</button>`; }).join('')}</section>${g === 'suruyor' ? '' : yardim()}`;
}
const kitapVar = k => [D.haftanin, ...D.adaylar, ...D.izlenenler].find(x => x && (x.imdb === k.id || KITAP.anahtar(x.film.ad, x.film.yazar) === KITAP.anahtar(k.ad, k.yazar)));

let aramaSuresi, aramaIptal;
function ara(q) {
  arama = { q, sonuc: null, hata: '' };
  clearTimeout(aramaSuresi); aramaIptal?.abort();
  const t = q.trim();
  const goster = () => { const s = $('#sonuclar'); if (s) s.innerHTML = sonucCiz(); };
  const link = kitapMi() && t.match(/(?:https?:\/\/)?(?:www\.)?(?:1000kitap|goodreads|idefix)\.com\/\S+|https?:\/\/\S+/i)?.[0];
  arama.link = !!link;
  goster();
  if (t.length < 2) return;
  aramaSuresi = setTimeout(async () => {
    const c = aramaIptal = new AbortController();
    if (kitapMi()) {
      try {
        if (link) { const k = await linkOku(link, c.signal); if (c.signal.aborted) return; $('#ara')?.blur(); arama = { q: '', sonuc: null, hata: '' }; ciz(); return kitapOnerAc(k); }
        arama.sonuc = await KITAP.ara(t, c.signal);
      } catch (e) { if (c.signal.aborted) return; arama.hata = link ? e.message : 'Kitap arama servisine ulaşılamadı. Biraz sonra yeniden dene.'; }
      if (c.signal.aborted) return;
      if (link || arama.sonuc?.length || t.length < 4) return goster();
      // Kataloglarda yoksa geniş arama kendiliğinden başlar; yazmayı sürdürene boşuna aranmaz
      arama.genis = 'suruyor'; goster();
      aramaSuresi = setTimeout(genisAra, 700);
      return;
    }
    try {
      const y = await fetch(`${CINEMETA}/catalog/movie/top/search=${encodeURIComponent(t)}.json`, { signal: c.signal });
      if (!y.ok) throw 0;
      arama.sonuc = ((await y.json()).metas || []).filter(m => /^tt\d{5,10}$/.test(m.id)).slice(0, 30);
    } catch { if (c.signal.aborted) return; arama.hata = 'Film arama servisine ulaşılamadı. Biraz sonra yeniden dene.'; }
    if (!c.signal.aborted) goster();
  }, link ? 50 : kitapMi() ? 600 : 350);
}

// Kataloglarda çıkmayan kitabı sunucudaki işlev Goodreads ve 1000Kitap'ta arar
async function genisAra() {
  const bu = arama, c = aramaIptal;
  const goster = () => { const s = $('#sonuclar'); if (s && arama === bu) s.innerHTML = sonucCiz(); };
  bu.genis = 'suruyor'; goster();
  try {
    const { kitaplar, kod } = await sunucuIsi({ ara: bu.q.trim() }, c?.signal);
    if (kod === 'SINIR') { bu.genis = 'sinir'; return goster(); }
    if (!kitaplar) throw 0;
    const eski = [...bu.sonuc || []], yeni = [];
    const ayni = (a, b) => KITAP.anahtar(a.ad, a.yazar) === KITAP.anahtar(b.ad, b.yazar) || !!a.isbn && a.isbn === b.isbn;
    for (const k of kitaplar) {
      if (yeni.some(x => ayni(x, k))) continue;
      // Listede zaten varsa bulunanla tamamlanıp öne alınır: adı düzgün yazılmış, kapağı ve açıklaması vardır
      const n = eski.findIndex(x => ayni(x, k)), v = n < 0 ? {} : eski.splice(n, 1)[0];
      yeni.push({ ...v, ...Object.fromEntries(Object.entries(k).filter(([, x]) => x)), id: await KITAP.kimlik(k.ad, k.yazar) });
    }
    if (yeni.length || !bu.hata) { bu.sonuc = [...yeni, ...eski]; bu.hata = ''; }
    bu.genis = yeni.length ? 'bitti' : 'bos';
  } catch { if (c?.signal.aborted) return; bu.genis = 'hata'; }
  goster();
}

const sunucuIsi = async (is, sinyal) => {
  const t = token, y = await (await fetch(`${AYAR.supabaseAdresi.replace(/\/+$/, '')}/functions/v1/bildirim`, { method: 'POST', signal: sinyal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...is, token: t }) })).json();
  if (y?.kod === 'OTURUM_YOK') { oturumuKapat(t); throw new Error('Oturumun kapanmış, yeniden giriş yap.'); }
  return y;
};

// Sayfayı sunucudaki işlev okur; tarayıcı başka siteleri okuyamaz
async function linkOku(link, sinyal) {
  let y;
  try {
    y = await sunucuIsi({ link: /^http/i.test(link) ? link : 'https://' + link }, sinyal);
  } catch { throw new Error('Link okunamadı. Biraz sonra yeniden dene ya da kitabı elle ekle.'); }
  if (!y.kitap) throw new Error(y.hata || 'Link okunamadı.');
  return { ...y.kitap, id: await KITAP.kimlik(y.kitap.ad, y.kitap.yazar) };
}

// ---------- Sohbet ----------

const sohbetler = new Map();   // film başına son mesajlar ve yarım kalan taslak
const sohbet = id => { if (!sohbetler.has(id)) sohbetler.set(id, { surum: null, mesajlar: null, taslak: '', spoiler: false, hata: false, yanit: null, menu: 0 }); return sohbetler.get(id); };
const okunan = id => +yazar.oku(ozel('fk_okunan', id)) || 0;

function sohbetKutusu(id, sinif) {
  const s = sohbet(id);
  return `<section class="sohbet" data-sohbet="${id}">
    <div class="${sinif}"><h2>Sohbet</h2><div class="mesajlar" role="log" aria-label="Sohbet mesajları" tabindex="0"></div></div>
    <form class="${sinif} yazma" data-form="mesaj" data-id="${id}">
      <div class="yanit-cubugu" ${s.yanit ? '' : 'hidden'}>${yanitCubugu(s, id)}</div>
      <div class="arama ${s.taslak ? 'dolu' : ''}"><div class="kart arama-kutu"><input class="mesaj" data-mesaj="${id}" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Mesaj yaz" aria-label="Mesaj" value="${esc(s.taslak)}"></div>
        <button class="yuvarlak gonder ayrilan" aria-label="Gönder">${ik('gonder')}</button></div><p class="kalan" hidden></p>
      <label class="secim spoiler-d"><input type="checkbox" role="switch" data-spoiler="${id}" ${s.spoiler ? 'checked' : ''}><span>Spoiler içeriyor</span></label></form></section>`;
}

const alinti = y => `<b>${esc(y.ad)}</b><span>${y.metin == null ? 'Spoiler' : esc(y.metin)}</span>`;
const yanitCubugu = (s, id) => s.yanit ? `<div class="alinti-kutu">${alinti(s.yanit)}</div><button class="yanit-iptal" type="button" data-is="yanit-iptal" data-film="${id}" aria-label="Yanıtlamaktan vazgeç">${ik('kapat')}</button>` : '';
function yanitSec(id, yanit) {
  sohbet(id).yanit = yanit;
  for (const f of document.querySelectorAll(`[data-sohbet="${id}"] .yazma`)) {
    const c = f.querySelector('.yanit-cubugu');
    c.innerHTML = yanitCubugu(sohbet(id), id); c.hidden = !yanit;
    if (yanit) f.querySelector('.mesaj').focus();
  }
}

function mesajZamani(z) {
  const t = new Date(z), gun = d => d.toLocaleDateString('sv');
  const saat = t.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
  return gun(t) === gun(new Date()) ? saat : `${t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${saat}`;
}

// Spoiler, yazana ve filme puan verenlere açık görünür. Ötekilere metin sunucudan hiç gelmez;
// gördükleri silik yazı uydurmadır.
function balon(m, id, silinir, acik) {
  const kilitli = m.metin == null;
  const alt = m.yanit ? `<button class="alinti-kutu" type="button" data-is="mesaja-git" data-id="${m.yanit.id}" aria-label="Yanıtlanan mesaja git">${alinti(m.yanit)}</button>` : '';
  const b = kilitli
    ? `<p class="balon silik"><span class="gizli" aria-hidden="true">Bu ${sz('filmin', 'kitabın')} sonunda olanlar</span><span class="not">Spoiler, puan verince açılır</span></p>`
    : `<div class="balon">${alt}${esc(m.metin)}${m.spoiler ? ' <span class="etiket">Spoiler</span>' : ''}</div>`;
  if (kilitli && !silinir) return `<div class="satir">${b}</div>`;   // okuyamadığı mesaja yanıt veremez
  return `<div class="satir">${b}<button class="uc-nokta" type="button" data-is="menu" data-menu="mesaj" data-id="${m.id}" data-film="${id}" aria-label="${m.ben ? 'Mesajın' : esc(m.ad) + ' mesajı'} için seçenekler" aria-expanded="${acik}">${ik('nokta')}</button></div>`;
}

function mesajlariCiz(id, sonaIn) {
  const s = sohbet(id);
  for (const k of document.querySelectorAll(`[data-sohbet="${id}"] .mesajlar`)) {
    const sonda = sonaIn || !k.childElementCount || k.scrollHeight - k.scrollTop - k.clientHeight < 60;
    if (!s.mesajlar) k.innerHTML = `<p class="soluk">${s.hata ? 'Sohbet yüklenemedi, yeniden deneniyor.' : 'Yükleniyor'}</p>`;
    else if (!s.mesajlar.length) k.innerHTML = `<p class="soluk">İlk mesajı sen yaz. ${sz('Filmi izlemeyenler', 'Kitabı bitirmeyenler')} için spoiler olan mesajını işaretle.</p>`;
    else k.innerHTML = s.mesajlar.map((m, i) => {
      const once = s.mesajlar[i - 1], devam = once && once.ad === m.ad && new Date(m.zaman) - new Date(once.zaman) < 300000;
      const silinir = silebilir(m);
      return `<div data-m="${m.id}" class="m ${m.ben ? 'ben' : ''} ${devam ? 'devam' : ''} ${s.menu === m.id ? 'secik' : ''}">${m.ben || devam ? '' : kisi(m.ad)}
        ${devam ? '' : `<small>${m.ben ? '' : `<b>${esc(m.ad)}</b> `}${mesajZamani(m.zaman)}</small>`}
        ${balon(m, id, silinir, s.menu === m.id)}</div>`;
    }).join('');
    if (sonda) k.scrollTop = k.scrollHeight;
  }
  menuYerlestir();
}

// Açılan cam: mesajların ve üyelerin üç nokta menüsü ile açılır listeler. Dokunulan düğmeden (basılı tutulduysa mesajdan) büyüyerek çıkar, kapanınca oraya döner.
// Sayfanın üstünde ayrı durur, altındaki liste yenilenince kapanmaz.
const silebilir = m => m.ben || D.ben.yonetici;
const menuKutu = Object.assign(document.createElement('div'), { id: 'menu', popover: 'manual' });
let menu = null, acilan = null;   // menu: { anahtar, bul, hiza, sinir, sag, kapaninca, rol, tavan }; acilan: ekrandaki cam, kapanırken de sürer
const menuIs = (ne, simge, ad, veri, sil) => `<button type="button" data-is="${ne}" ${Object.entries(veri).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} ${sil ? 'class="sil"' : ''}>${ik(simge)}<span>${ad}</span></button>`;
const MENULER = {
  mesaj({ film, id }) {
    const s = sohbet(film), m = s.mesajlar?.find(x => x.id === +id), veri = { film, id };
    if (!m) return;
    s.menu = m.id;
    return {
      ad: 'Mesaj seçenekleri', sag: m.ben, hiza: '.balon', sinir: '.mesajlar', kapaninca: () => { s.menu = 0; },
      bul: () => (pencere.open ? pencere : icerik).querySelector(`[data-sohbet="${film}"] [data-m="${id}"]`),
      ic: (m.metin == null ? '' : menuIs('yanitla', 'yanit', 'Yanıtla', veri) + menuIs('mesaj-kopya', 'kopya', 'Kopyala', veri)) + (silebilir(m) ? menuIs('mesaj-sil', 'sil', 'Sil', { ...veri, onay: 'Silinsin mi?' }, 1) : '')
    };
  },
  uye({ id }) {
    const u = D.uyeler.find(x => x.id === id);
    if (!u) return;
    const is = (islem, simge, ad, onay, sil) => menuIs('yonet', simge, ad, { islem, uye: id, onay }, sil);
    return {
      ad: `${u.ad} için seçenekler`, sag: true, hiza: '.uc-nokta', sinir: 'dialog', bul: () => pencere.querySelector(`[data-uye-satir="${id}"]`),
      ic: (u.yonetici ? is('yonetici_al', 'kalkan', 'Yöneticiliği kaldır', 'Kaldırılsın mı?') : is('yonetici_yap', 'kalkan', 'Yönetici yap', 'Yönetici olsun mu?'))
        + is('pin_sifirla', 'anahtar', 'PIN sıfırla', 'PIN sıfırlansın mı?') + is('uye_cikar', 'cikar', 'Kulüpten çıkar', 'Üye çıksın mı?', 1)
    };
  },
  liste({ id }) {
    const s = pencere.querySelector('#' + id);
    return s && {
      ad: $(`#${id}L`).textContent, rol: 'listbox', hiza: '.secici', sinir: 'dialog', tavan: 312, bul: () => pencere.querySelector(`[data-secici="${id}"]`),
      ic: [...s.options].map((o, n) => `<button type="button" role="option" tabindex="-1" data-is="liste-sec" data-id="${id}" data-n="${n}" aria-selected="${o.selected}"><span>${esc(o.text)}</span>${ik('tamam')}</button>`).join('')
    };
  }
};
// Açılır liste: değeri gizli bir select taşır, form onu okur
const secici = (id, ad, secenekler, deger) => `<label id="${id}L">${ad}</label><div data-secici="${id}"><button type="button" class="secici" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${id}L" data-is="menu" data-menu="liste" data-id="${id}"><span>${esc(secenekler.find(([v]) => v === deger)?.[1])}</span></button>
  <select id="${id}" hidden>${secenekler.map(([v, y]) => `<option value="${v}" ${v === deger ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select></div>`;
const menuAnahtari = d => `${d.dataset.menu} ${d.dataset.id}`;
const menuDugmesi = m => m.bul()?.querySelector('[data-menu]');
function menuAc(dugme, klavyeyle, nokta) {
  menuKapat(); menuBitir();
  const y = MENULER[dugme.dataset.menu]({ ...dugme.dataset }), satir = y?.bul();
  if (!satir || !y.ic) { y?.kapaninca?.(); return false; }
  menu = { ...y, anahtar: menuAnahtari(dugme) };
  menuKutu.innerHTML = `${y.rol ? `<svg aria-hidden="true"><path class="damla"/></svg><div class="damla-yazi" aria-hidden="true">${dugme.innerHTML}</div>` : ''}<div class="menu-ic">${y.ic}</div>`;
  menuKutu.setAttribute('role', y.rol || 'group'); menuKutu.setAttribute('aria-label', y.ad); menuKutu.style.cssText = '';
  satir.classList.add('secik'); dugme.setAttribute('aria-expanded', 'true');
  (pencere.open ? pencere : document.body).append(menuKutu); menuKutu.showPopover();
  const ic = menuKutu.querySelector('.menu-ic');
  if (y.rol) ic.style.minWidth = dugme.offsetWidth + 'px';
  menu.en = ic.offsetWidth + (y.rol ? 0 : 1); menu.boy = ic.offsetHeight;   // “Silinsin mi?” yazınca genişliği oynamasın
  ic.style.width = menu.en + 'px';
  acilan = { ic, dugme, nokta, rol: y.rol, yon: 1, onceki: 0, yer: null, cizici: y.rol ? damlaCizici() : buyumeCizici() };
  menuYerlestir();
  if (!menu) return false;
  ic.style.height = acilan.yer.h + 'px'; ic.classList.toggle('uzun', menu.boy > acilan.yer.h + 1);
  const secili = y.rol && ic.querySelector('[aria-selected=true]');
  if (secili) ic.scrollTop = secili.offsetTop - (ic.clientHeight - secili.offsetHeight) / 2;
  if (y.rol || klavyeyle) (secili || ic.querySelector('button')).focus({ preventScroll: true });
  if (azHareket()) { acilan.yer.a = kutuOlc(dugme); acilan.cizici.bitir(acilan); } else { if (!nokta) dugme.classList.add('eridi'); camAkisi(); }
  return true;
}
function menuKapat(odakla) {
  if (!menu) return;
  const m = menu, satir = m.bul(), d = menuDugmesi(m);
  m.kapaninca?.(); menu = null;
  satir?.classList.remove('secik'); d?.setAttribute('aria-expanded', 'false');
  if (odakla) d?.focus({ preventScroll: true });
  if (azHareket() || !acilan?.yer || !menuKutu.matches(':popover-open')) return menuBitir();   // yer yoksa satır görünmüyordu, hiç açılmadı
  menuKutu.inert = true;
  if (!d) { const c = acilan; menuKutu.animate({ opacity: 0 }, { duration: 120, fill: 'forwards' }).onfinish = () => { if (acilan === c) menuBitir(); }; c.yon = 0; return; }   // satırı silindiyse olduğu yerde söner
  if (acilan.dugme !== d) { acilan.dugme = d; if (!acilan.nokta) d.classList.add('eridi'); }
  const bosta = !acilan.yon || !acilan.onceki; acilan.yon = -1; acilan.nokta = null; acilan.kapanis = 0;
  if (bosta) camAkisi();
}
function menuBitir() {
  if (menuKutu.matches(':popover-open')) menuKutu.hidePopover();
  acilan?.dugme.classList.remove('eridi'); acilan = null;
  menuKutu.getAnimations().forEach(a => { a.onfinish = null; a.cancel(); }); menuKutu.inert = false;
}
const kutuOlc = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
function camAkisi() {
  const c = acilan;
  c.onceki = performance.now();
  const adim = () => {
    if (acilan !== c || !c.yon) return;
    const simdi = performance.now(), dt = Math.min(.034, (simdi - c.onceki) / 1000);
    c.onceki = simdi; if (c.yon < 0) c.kapanis += dt;
    if (!c.dugme.isConnected) { const d = menu && menuDugmesi(menu); if (d) { c.dugme = d; if (!c.nokta) d.classList.add('eridi'); } else if (!menu) return menuBitir(); }
    c.yer.a = c.nokta || kutuOlc(c.dugme);
    if (c.cizici.ilerle(c, dt)) return requestAnimationFrame(adim);
    c.onceki = 0;
    if (c.yon < 0) menuBitir(); else c.cizici.bitir(c);
  };
  adim();
}
// Satırın altında, yer yoksa üstünde durur; satır kaydırılıp gözden kaybolursa ya da silinirse kapanır
function menuYerlestir(e) {
  if (!menu || menuKutu.contains(e?.target)) return;
  const satir = menu.bul();
  if (!satir) return menuKapat();
  const b = satir.querySelector(menu.hiza).getBoundingClientRect(), l = satir.closest(menu.sinir).getBoundingClientRect(), g = window.visualViewport, c = acilan;
  const ust = (g?.offsetTop || 0) + 12, alt = ust + (g?.height || innerHeight) - 24, y0 = Math.max(b.top, l.top), y1 = Math.min(b.bottom, l.bottom), ara = menu.rol ? 12 : 8;
  if (y1 - y0 < 8 || y1 < ust - 12 || y0 > alt + 12) return menuKapat();
  const altYer = alt - y1 - ara, ustYer = y0 - ara - ust, istenen = Math.min(menu.boy, menu.tavan || 1e4);
  const asagi = c.yer ? c.yer.asagi : istenen <= altYer || altYer >= ustYer;   // açıkken taraf değiştirmez
  const h = c.yer ? c.yer.h : Math.min(istenen, Math.max(120, asagi ? altYer : ustYer)), w = menu.en, yeni = !c.yer;
  c.yer = {
    asagi, w, h, a: c.yer?.a, sag: menu.sag, x: Math.max(12, Math.min(innerWidth - w - 12, menu.sag ? b.right - w : b.left)),
    y: menu.rol ? (asagi ? b.bottom + ara : b.top - ara - h) : Math.max(ust, Math.min(alt - h, asagi ? y1 + ara : y0 - ara - h))
  };
  if (!yeni && !c.onceki) { c.yer.a = kutuOlc(c.dugme); c.cizici.bitir(c); }
}

// --- Camın akışı. Yay hesabı, sabitler ve boynun inceliş kuralı Bilal Abdullah Gürşen'in liquid-glass'ından uyarlandı (MIT, github.com/bilalgursen/liquid-glass, bkz. LISANSLAR.md)
const kis = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), kar = (a, b, o) => a + (b - a) * o, yumusat = (a, b, v) => { const t = kis((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function yay(s, hedef, hiz, sonum, dt) {
  const d = s.x - hedef;
  if (sonum > .9995) { const b = s.v + hiz * d, e = Math.exp(-hiz * dt); s.x = hedef + (d + b * dt) * e; s.v = (s.v - hiz * b * dt) * e; }
  else {
    const wd = hiz * Math.sqrt(1 - sonum * sonum), b = (s.v + sonum * hiz * d) / wd, e = Math.exp(-sonum * hiz * dt), c = Math.cos(wd * dt), n = Math.sin(wd * dt), x = (d * c + b * n) * e;
    s.x = hedef + x; s.v = e * wd * (b * c - d * n) - sonum * hiz * x;
  }
}
// Üç nokta menüsü: düğmenin camı menüye doğru hap gibi fırlar, şişer, az öteye geçip yerine oturur. Öndeki kenar ile boy ayrı yaylarda, arkası bu yüzden geriden gelir.
function buyumeCizici() {
  const y = { yol: { x: 0, v: 0 }, kenarA: { x: 0, v: 0 }, boyA: { x: 0, v: 0 }, kenarX: { x: 0, v: 0 }, boyX: { x: 0, v: 0 } };
  const ACIL = { yol: [.94, .18], kenarA: [.43, .47], boyA: [.33, 0], kenarX: [.54, .28], boyX: [.58, .2] }, HIZ = 1.2;
  const eksen = (c0, h0, c1, h1, e, s) => {
    const dh = h1 - h0, w = kis(Math.abs(c1 - c0) / Math.max(Math.abs(dh), 1)), q = kar(e, s, w);
    return [c0 + (c1 - c0) * e + w * Math.sign(c1 - c0) * dh * (e - q), Math.max(h0 + dh * q, .5)];
  };
  const ciz = (c, son) => {
    const { a, x, y: yy, w, h, asagi, sag } = c.yer, p = son ? 1 : y.yol.x, k = menuKutu.style, ic = c.ic.style, uzak = kis(p);
    const [cx, hx] = son ? [x + w / 2, w / 2] : eksen(a.x + a.w / 2, a.w / 2, x + w / 2, w / 2, y.kenarX.x, y.boyX.x);
    const [cy, hy] = son ? [yy + h / 2, h / 2] : eksen(a.y + a.h / 2, a.h / 2, yy + h / 2, h / 2, y.kenarA.x, y.boyA.x);
    const yari = Math.min(hx, hy), kose = kar(Math.min(a?.w ?? 0, a?.h ?? 0) / 2, 24, uzak);
    k.left = cx - hx + 'px'; k.top = cy - hy + 'px'; k.width = 2 * hx + 'px'; k.height = 2 * hy + 'px';
    k.borderRadius = Math.min(yari, kar(Math.max(kose, yari), kose, yumusat(.55, .85, uzak))) + 'px';
    k.opacity = son ? '' : c.nokta || c.yon < 0 ? yumusat(0, .16, p) : 1;
    // İçindekiler düğmenin köşesinden, biraz büyük ve bulanıkken netleşerek yerine oturur
    const gor = son ? 1 : yumusat(.3, .7, p) * (c.yon < 0 ? kis(1 - c.kapanis / .11) : 1), zum = son ? 1 : 1 + .2 * (1 - yumusat(.45, 1, p));
    ic.height = h + 'px'; ic.left = sag ? 'auto' : 0; ic.right = sag ? 0 : 'auto'; ic.top = asagi ? 0 : 'auto'; ic.bottom = asagi ? 'auto' : 0;
    ic.transformOrigin = `${sag ? '100%' : '0%'} ${asagi ? '0%' : '100%'}`; ic.transform = zum === 1 ? '' : `scale(${zum.toFixed(4)})`;
    ic.opacity = gor === 1 ? '' : gor; ic.filter = gor === 1 ? '' : `blur(${((1 - gor) * 6).toFixed(2)}px)`;
    if (c.yon < 0 && p < .22) c.dugme.classList.remove('eridi');
  };
  return {
    ilerle(c, dt) {
      let canli = false; const ac = c.yon > 0;
      for (const ad in y) { const [sure, sek] = ac ? ACIL[ad] : [.44, .06]; yay(y[ad], ac ? 1 : 0, 2 * Math.PI / sure * (ac ? HIZ : 1), 1 - sek, dt); canli ||= Math.abs(y[ad].x - (ac ? 1 : 0)) > .0015 || Math.abs(y[ad].v) > .02; }
      if (!ac && y.yol.x < .012) canli = false;
      if (canli) ciz(c);
      return canli;
    },
    bitir: c => ciz(c, true)
  };
}
// Açılır liste: kutu ile liste tek bir su kütlesidir; liste kutudan şişerek iner, aradaki boyun incelip kopar, iki damla da titreyip durulur. Kapanış aynısının tersi.
function damlaCizici() {
  const ADIM = 1 / 120, HIZ = 1.12, KAPANIS = 2.5, yol = menuKutu.querySelector('.damla'), svg = yol.parentNode, yazi = menuKutu.querySelector('.damla-yazi'), PAY = 64;
  let kareler, olcu = '', t = 0, ogeler;
  const sekil = (f, a, c, yon) => {
    const y = kis(f.ac, -.04, 1.08), o = kis(y), tut = f.bag * yumusat(0, .6, o), r = f.sars;
    const gov = { x: a.x + a.w / 2, y: a.y + a.h / 2 + yon * 5 * tut - yon * 1.6 * r, hx: a.w / 2 - .75 - 1.5 * tut + 2.2 * r, hy: a.h / 2 - .75 + tut - 1.8 * r };
    const kenar = yon < 0 ? a.y : a.y + a.h, yakinSon = yon < 0 ? c.y + c.h : c.y, uzakSon = yon < 0 ? c.y : c.y + c.h;
    const yakin = kar(kenar - yon * 20, yakinSon - yon * 9 * f.bag, yumusat(0, .55, o)) + yon * 4.5 * r * yumusat(0, .35, o), uzak = kar(kenar - yon, uzakSon, y) + yon * 2 * r;
    const hx = kar(a.w * .22, c.w / 2, y) * (1 - .01 * r), hy = Math.max(Math.abs(uzak - yakin) / 2, .5), cikis = yon * (uzak - kenar);
    const k = Math.max(50 * f.bag * yumusat(-4, 52, cikis), .05);
    return { gov, lis: { x: kar(gov.x, c.x + c.w / 2, o), y: (yakin + uzak) / 2, hx, hy, r: Math.min(kar(24, 43, kis(f.bag)), hx, hy) }, k, boyun: a.w * kar(.2, .6, kis(f.bag)), bitisik: k > 2 * Math.max(yon * (yakin - (gov.y + yon * gov.hy)), 0), cikis: yumusat(0, 48, cikis) };
  };
  const hesapla = (a, c, yon) => {   // açılışın bütün kareleri; kapanış bunları geriye oynatır
    const ac = { x: 0, v: 0 }, bag = { x: 1, v: 0 }, sars = { x: 0, v: 0 }; let bitisik = true, koptu = false;
    kareler = [{ ac: 0, bag: 1, sars: 0 }];
    for (let i = 0; i < 156; i++) {
      yay(ac, 1, 11, 1, ADIM); yay(bag, ac.x < .1 ? 1 : 0, koptu ? 30 : 5.6, 1, ADIM); yay(sars, 0, 19, .27, ADIM);
      const f = { ac: ac.x, bag: bag.x, sars: sars.x }, s = sekil(f, a, c, yon);
      if (bitisik && !s.bitisik && !koptu) { koptu = true; sars.v += 30; }
      bitisik = s.bitisik; kareler.push(f);
    }
  };
  const kutuUzak = (px, py, k, r) => { const qx = Math.abs(px - k.x) - k.hx + r, qy = Math.abs(py - k.y) - k.hy + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
  // Kütlenin dış çizgisi: her satırda sol ve sağ kenar aranır. Satırda su yoksa çizgi orada ikiye ayrılır.
  const cizgi = s => {
    const { gov, lis, k, boyun } = s, rg = Math.min(gov.hx, gov.hy);
    const su = (x, y) => {
      const A = kutuUzak(x, y, lis, lis.r), B = kutuUzak(x, y, gov, rg), n = (x - gov.x) / boyun, q = Math.max(k * Math.exp(.2 - Math.sqrt(n * n + .04)), .001), h = kis(.5 + .5 * (B - A) / q);
      return kar(B, A, h) - q * h * (1 - h);
    };
    const uclar = [gov.y - gov.hy, gov.y + gov.hy, lis.y - lis.hy, lis.y + lis.hy], bas = Math.min(...uclar) - 6, son = Math.max(...uclar) + 6, satir = [];
    for (let y = bas; y < son; y += 2.5) satir.push(y);
    for (const u of uclar) for (const o of [.03, .25, .7, 1.4, 2.4, 3.8, 5.5]) satir.push(u - o, u + o);
    satir.sort((p, q) => p - q);
    const sol0 = Math.min(gov.x - gov.hx, lis.x - lis.hx) - 24, sag0 = Math.max(gov.x + gov.hx, lis.x + lis.hx) + 24, tohum = [gov.x, lis.x];
    const ara = (dis, ic, y) => { for (let i = 0; i < 12; i++) { const m = (dis + ic) / 2; su(m, y) > 0 ? dis = m : ic = m; } return (dis + ic) / 2; };
    let d = '', sol = [], sag = [];
    const kapa = () => { if (sol.length > 1) d += 'M' + sol.concat(sag.reverse()).join('L') + 'Z'; sol = []; sag = []; };
    for (const y of satir) {
      const x = su(tohum[0], y) <= su(tohum[1], y) ? tohum[0] : tohum[1];
      if (su(x, y) > 0) { kapa(); continue; }
      sol.push(ara(sol0, x, y).toFixed(1) + ' ' + y.toFixed(1)); sag.push(ara(sag0, x, y).toFixed(1) + ' ' + y.toFixed(1));
    }
    kapa();
    return d;
  };
  const ciz = (c, son) => {
    const { a, x, y, w, h, asagi } = c.yer;
    if (!a || a.w < 1 || a.h < 1 || w < 1 || h < 1) return;
    const yon = asagi ? 1 : -1, X = Math.min(a.x, x) - PAY, Y = Math.min(a.y, y) - PAY, k = menuKutu.style, ic = c.ic.style;
    const A = { ...a, x: a.x - X, y: a.y - Y }, C = { x: x - X, y: y - Y, w, h }, o = [A.x, A.y, a.w, a.h, C.x, C.y, w, h].map(v => v.toFixed(1)).join();
    if (o !== olcu) {
      if (!kareler) hesapla(A, C, yon);
      olcu = o; svg.setAttribute('width', Math.max(A.x + a.w, C.x + w) + PAY); svg.setAttribute('height', Math.max(A.y + a.h, C.y + h) + PAY);
      Object.assign(yazi.style, { left: A.x + 'px', top: A.y + 'px', width: a.w + 'px', height: a.h + 'px' });
      ic.left = C.x + 'px'; ic.top = C.y + 'px'; ic.height = h + 'px';
      k.width = svg.getAttribute('width') + 'px'; k.height = svg.getAttribute('height') + 'px';
    }
    k.left = X + 'px'; k.top = Y + 'px';
    const n = son ? kareler.length - 1 : kis(t / ADIM, 0, kareler.length - 1), i = Math.min(kareler.length - 2, Math.floor(n)), p = kareler[i], q = kareler[i + 1], f = {};
    for (const ad in p) f[ad] = kar(p[ad], q[ad], n - i);
    if (son) f.bag = f.sars = 0, f.ac = 1;
    const s = sekil(f, A, C, yon), L = s.lis;
    yol.setAttribute('d', cizgi(s));
    svg.style.setProperty('--cikis', s.cikis.toFixed(3)); yazi.classList.toggle('acik', c.yon > 0);
    // Seçenekler liste yerine otururken kutuya yakın olandan başlayarak belirir
    ogeler ||= [...c.ic.children].filter(b => b.offsetTop + b.offsetHeight > c.ic.scrollTop && b.offsetTop < c.ic.scrollTop + h);
    const ilk = kareler.findIndex(z => z.ac > .62) * ADIM, sol = C.x, ust = C.y;
    ic.clipPath = son ? '' : `inset(${Math.max(0, L.y - L.hy - ust).toFixed(1)}px ${Math.max(0, sol + w - L.x - L.hx).toFixed(1)}px ${Math.max(0, ust + h - L.y - L.hy).toFixed(1)}px ${Math.max(0, L.x - L.hx - sol).toFixed(1)}px round 24px)`;
    ic.opacity = c.yon < 0 ? kis(1 - c.kapanis / .1) : '';
    ogeler.forEach((b, j) => { const g = son ? 1 : yumusat(0, .2, t - ilk - (asagi ? j : ogeler.length - 1 - j) * .032); b.style.opacity = g === 1 ? '' : g; b.style.transform = g === 1 ? '' : `translateY(${(-7 * yon * (1 - g)).toFixed(1)}px) scale(${(.96 + .04 * g).toFixed(3)})`; });
  };
  return {
    ilerle(c, dt) {
      if (kareler) t = Math.min(t, (kareler.length - 1) * ADIM) + dt * (c.yon > 0 ? HIZ : -KAPANIS);
      if (c.yon < 0 && !kareler) return false;
      if (c.yon < 0 && !c.kisaldi) { c.kisaldi = true; let i = kareler.length - 1; while (i > 1 && kareler[i].ac > .985) i--; t = Math.min(t, i * ADIM); }   // durulmuş son kısım geri oynatılmaz
      if (kareler && (c.yon > 0 ? t >= (kareler.length - 1) * ADIM : t <= 0)) return false;
      ciz(c);
      return true;
    },
    bitir(c) { ciz(c, true); }
  };
}
// Klavye: oklar, Home, End ve listede harfle arama
let yazilan = '', yazilma = 0;
addEventListener('keydown', e => {
  if (!menu) {
    if (e.target.matches?.('.secici') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); menuAc(e.target, true); }
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return menuKapat(true); }
  const o = [...menuKutu.querySelectorAll('button')], n = o.indexOf(document.activeElement);
  if (n < 0) return;
  if (e.key === 'Tab') { e.preventDefault(); return menuKapat(true); }
  let i = { ArrowDown: Math.min(o.length - 1, n + 1), ArrowUp: Math.max(0, n - 1), Home: 0, End: o.length - 1 }[e.key];
  if (i == null && menu.rol && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const simdi = performance.now(); yazilan = (simdi - yazilma > 700 ? '' : yazilan) + e.key.toLocaleLowerCase('tr'); yazilma = simdi;
    i = o.findIndex(x => x.textContent.trim().toLocaleLowerCase('tr').startsWith(yazilan));
  }
  if (i == null || i < 0) return;
  e.preventDefault(); o[i].focus();
}, true);
// Basılı tutma: parmak kaymadan yarım saniyeye yakın durursa menü açılır, kalkarken gelen dokunma yutulur
let basili = null, basiliYut = 0;
const parmakAlti = e => ({ x: e.clientX - 20, y: e.clientY - 20, w: 40, h: 40 });
const basilanSatir = e => e.closest?.('.uc-nokta') ? null : e.closest?.('.m .balon, .uyeler li')?.closest('.m, li').querySelector('.uc-nokta');   // satırın üç noktası
const basiliBirak = e => { if (basili && (!e || e.pointerId === basili.id)) { clearTimeout(basili.sure); if (basili.acildi) basiliYut = performance.now() + 120; basili = null; } };
document.addEventListener('pointerdown', e => {
  if (menu && !e.target.closest?.('#menu, [data-menu]')) menuKapat();
  const b = e.isPrimary && e.pointerType !== 'mouse' && basilanSatir(e.target);
  if (!b) return;
  const mesaj = e.target.closest('.balon');
  const t = basili = { id: e.pointerId, x: e.clientX, y: e.clientY, acildi: false };
  t.sure = setTimeout(() => {
    if (basili !== t || !b.isConnected) return;
    t.acildi = menuAc(b, false, mesaj && parmakAlti(e));   // mesajda parmağın altından çıkar
    if (t.acildi) navigator.vibrate?.(10);
  }, 420);
});
document.addEventListener('pointermove', e => { if (basili && e.pointerId === basili.id && !basili.acildi && Math.hypot(e.clientX - basili.x, e.clientY - basili.y) > 9) basiliBirak(); });
for (const o of ['pointerup', 'pointercancel']) document.addEventListener(o, basiliBirak);
addEventListener('click', e => { if (performance.now() < basiliYut && e.target.closest?.('.m, .uyeler, #menu')) { basiliYut = 0; e.preventDefault(); e.stopPropagation(); } }, true);
// Bilgisayarda sağ tık aynı menüyü açar; seçili yazı varsa tarayıcının kendi menüsü kalır
document.addEventListener('contextmenu', e => {
  const b = basilanSatir(e.target);
  if (!b || !getSelection().isCollapsed) return;
  if (menu?.anahtar === menuAnahtari(b) || menuAc(b, false, e.target.closest('.balon') && parmakAlti(e))) { e.preventDefault(); if (basili) { clearTimeout(basili.sure); basili.acildi = true; } }
});
addEventListener('scroll', menuYerlestir, { passive: true, capture: true });
addEventListener('resize', () => menuYerlestir()); window.visualViewport?.addEventListener('resize', () => menuYerlestir());

function mesajAl(id, y, sonaIn) {
  const s = sohbet(id), ilk = !s.mesajlar;
  s.hata = false;
  if (y.mesajlar) { s.surum = y.surum; s.mesajlar = y.mesajlar; }
  if (y.mesajlar || ilk) mesajlariCiz(id, sonaIn || ilk);
  // Yalnızca haftanın filmi okunmamış işareti üretir
  const son = s.mesajlar?.at(-1)?.id || 0;
  if (D?.haftanin?.id === id && son > okunan()) yazar.yaz(ozel('fk_okunan'), son);
  okunmamisCiz();
}

async function sohbetYenile() {
  const k = (pencere.open ? pencere : icerik).querySelector('[data-sohbet]');
  if (!k || !token || document.hidden) return;
  const id = k.dataset.sohbet, s = sohbet(id);
  try { const y = await cagir('fk_mesajlar', { p_token: token, p_oneri: id, p_surum: s.surum }); if (D) mesajAl(id, y); }
  catch { if (!s.mesajlar && D) { s.hata = true; mesajlariCiz(id); } }
}

function sohbetleriKur() {
  menuYerlestir();   // sohbet sayfadan gittiyse menü de gider
  const k = (pencere.open ? pencere : icerik).querySelector('[data-sohbet]');
  if (!k) return;
  mesajlariCiz(k.dataset.sohbet, true);
  sohbetYenile();
}

const isaretle = (sekme, ad, var_, ek) => {
  const a = $(`#alt a[href="#${sekme}"]`);
  a.classList.toggle('yeni', var_);
  var_ ? a.setAttribute('aria-label', `${ad}, ${ek}`) : a.removeAttribute('aria-label');
};
const ADLAR = () => ({ hafta: { hafta: 'Bu hafta', ay: 'Bu ay' }[D?.kulup.donem] || 'Şimdi', adaylar: 'Adaylar', oner: sz('Film öner', 'Kitap öner'), izlenenler: sz('İzlenenler', 'Okunanlar') });
const gorulenler = id => { try { const g = JSON.parse(yazar.oku(ozel('fk_gorulen', id))); return Array.isArray(g) ? g : null; } catch { return null; } };
const yeniMesaj = (d, id) => !!d?.haftanin && d.haftanin.sonMesaj > okunan(id);
const yeniAday = (d, id) => { const g = gorulenler(id); return !!g && d.adaylar.some(a => !a.benimOnerim && !g.includes(a.id)); };
function okunmamisCiz() {
  const ad = ADLAR();
  isaretle('hafta', ad.hafta, yeniMesaj(D) && sayfa() !== 'hafta', 'yeni mesaj var');
  // Adaylar: bu telefonda henüz görülmemiş, başkasının önerisi
  if (!D) return isaretle('adaylar', ad.adaylar, false);
  const simdiki = JSON.stringify(D.adaylar.map(a => a.id)), g = gorulenler();
  if ((!g || sayfa() === 'adaylar') && JSON.stringify(g) !== simdiki) yazar.yaz(ozel('fk_gorulen'), simdiki);   // ilk açılışta eskiler yeni sayılmaz
  isaretle('adaylar', ad.adaylar, yeniAday(D), 'yeni öneri var');
}
function gecisIsaretle() {
  for (const b of document.querySelectorAll('.gecis button')) {
    const id = +b.dataset.id, d = onbellek.get(id), yeni = id !== aktif && !!d && (yeniMesaj(d, id) || yeniAday(d, id));
    b.classList.toggle('yeni', yeni); yeni ? b.setAttribute('aria-label', `${b.textContent}, yenilik var`) : b.removeAttribute('aria-label');
  }
}

// ---------- Bildirimler ----------

const TERCIHLER = () => [['film', `${secilenAdi()} belli olunca`], ['hatirlatma', 'Oy vermediysem, oylamanın bitmesine 24, 12 ve 3 saat kala'], ['mesaj', 'Sohbete mesaj gelince'], ['oneri', sz('Yeni film önerilince', 'Yeni kitap önerilince')]];
const kapali = (id = aktif) => !!yazar.oku(ozel('fk_bildirim_kapali', id));   // bu telefonda yalnızca bu kulübün bildirimi kapatılmış
const iosTarayici = /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone;
let abonelik = null;       // bu telefonun bildirim kaydı
let kayitOkundu = false;   // okunana kadar "kapalı" sanılıp kart bir an görünmesin

function bildirimDurumu() {
  if (!D?.bildirim) return 'yok';                       // veritabanı henüz güncellenmemiş
  if (!('PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator)) return iosTarayici ? 'ekle' : 'desteksiz';
  if (!D.bildirim.anahtar) return 'yok';
  if (Notification.permission === 'denied') return 'engelli';
  if (Notification.permission !== 'granted') return 'kapali';
  return abonelik ? (kapali() ? 'kapali' : 'acik') : kayitOkundu ? 'kapali' : 'yok';
}

const anahtarBayt = () => Uint8Array.from(atob(D.bildirim.anahtar.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
async function aboneKaydet(a) {
  const { endpoint, keys } = a.toJSON();
  await cagir('fk_abone', { p_token: token, p_adres: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  abonelik = a;
}

// Telefon bu kaydı ara sıra değiştirebilir; her açılışta bir kez eşitlenir.
const eslenen = new Set();
async function bildirimEsle() {
  if (eslenen.has(aktif) || !D?.bildirim?.anahtar || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
  const id = aktif;
  eslenen.add(id);
  try { abonelik = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* kayıt yok sayılır */ }
  kayitOkundu = true;
  if (!token || id !== aktif) { eslenen.delete(id); return; }
  if (!abonelik) { ciz(); izinSonradanVerildi(); return; }   // izin var ama kayıt yok: kart şimdi görünür
  if (kapali()) return ciz();
  try { await aboneKaydet(abonelik); } catch { eslenen.delete(id); }
}

// Chrome bazen izin penceresini hiç açmadan isteği engeller; ne yapılacağı burada anlatılır.
const izinAdimlari = () => /Android/.test(navigator.userAgent)
  ? `<ol class="adimlar"><li>Adres çubuğunun solundaki simgeye dokun (üstü çizili zil ya da ayar simgesi).</li>
      <li><b>İzinler</b> ya da <b>Bildirimler</b> satırını aç, bildirimlere <b>izin ver</b>.</li>
      <li>Buraya dön. İzin gelince bildirimler kendiliğinden açılır.</li></ol>
      <p class="soluk kucuk-yazi">Simge ya da satır yoksa: Chrome'da üç nokta, Ayarlar, Site ayarları, Bildirimler. Oradan ${esc(location.host)} için izin ver. Telefon ayarlarında Chrome'un bildirimleri de açık olmalı.</p>`
  : `<ol class="adimlar"><li>Telefonun ya da tarayıcının ayarlarında ${esc(document.title)} için bildirimlere izin ver.</li><li>Uygulamayı kapatıp yeniden aç.</li></ol>`;
function izinYardimi() {
  pencereAc(`<h2 id="pencereBaslik">Bildirim izni kapalı</h2><p class="soluk" style="margin-top:8px">Tarayıcı izin vermedi ya da soruyu göstermeden engelledi.</p>
    ${izinAdimlari()}<div class="dugmeler"><button class="d" data-is="bildirim-ac">Yeniden dene</button></div>`);
}

async function bildirimAc() {
  // İzin penceresi yalnızca dokunuşun hemen ardından açılabilir, bu yüzden ilk adım bu
  yazar.yaz('fk_bildirim_istedi', '1');
  if (await Notification.requestPermission() !== 'granted') { izinYardimi(); return false; }
  await telefonuKaydet();
  return true;
}

// Android'de Chrome'un sorusu kendiliğinden kapanabilir; izin sonradan site bilgilerinden verilirse buradan tamamlanır.
async function izinSonradanVerildi() {
  if (Notification.permission !== 'granted' || abonelik || !token || !D?.bildirim?.anahtar || !yazar.oku('fk_bildirim_istedi')) return;
  try { await telefonuKaydet(); } catch { return; }
  if (pencere.open) pencere.close();
  ciz(); bildir('Bildirimler açıldı.');
}

let kaydediliyor = null;   // izin yanıtı ve izin olayı aynı anda gelebilir; tek kayıt yapılsın
const telefonuKaydet = () => kaydediliyor ||= telefonuKaydetYap().finally(() => { kaydediliyor = null; });
async function telefonuKaydetYap() {
  const k = await navigator.serviceWorker.ready;
  let a = await k.pushManager.getSubscription();
  const secenek = { userVisibleOnly: true, applicationServerKey: anahtarBayt() };
  try { a ||= await k.pushManager.subscribe(secenek); }
  catch { throw new Error('Bildirim servisine ulaşılamadı. Biraz sonra yeniden dene.'); }
  await aboneKaydet(a);
  yazar.yaz(ozel('fk_bildirim_kapali'), null); eslenen.add(aktif); kayitOkundu = true;
}

// Yalnızca açık olan kulübün bildirimleri kapanır; öteki kulüp de kapalıysa telefonun kaydı silinir.
async function bildirimKapat() {
  const a = abonelik;
  yazar.yaz(ozel('fk_bildirim_kapali'), '1');
  const kullanan = kulupler.some(k => k.id !== aktif && !kapali(k.id));
  if (!kullanan) { abonelik = null; yazar.yaz('fk_bildirim_istedi', null); }
  if (!a) return;
  try { await cagir('fk_abone_sil', { p_token: token, p_adres: a.endpoint }); } finally { if (!kullanan) await a.unsubscribe().catch(() => {}); }
}

function bildirimDavetKarti() {
  if (!['kapali', 'engelli'].includes(bildirimDurumu()) || yazar.oku(ozel('fk_bildirim_sonra'))) return '';
  return `<section class="kart"><h2>Haberin olsun</h2><p class="soluk">${secilenAdi()}, yeni öneriler ve sohbet mesajları için bildirim al.</p>
    <div class="yan-yana"><button class="d" data-is="bildirim-ac">${ik('zil')}Bildirimleri aç</button><button class="d ikinci kucuk" data-is="bildirim-sonra">Şimdi değil</button></div></section>`;
}

function bildirimAyari() {
  const d = bildirimDurumu();
  if (d === 'yok') return '';
  const metin = { ekle: "iPhone'da bildirim için uygulamayı ana ekrana ekle (Paylaş, sonra Ana Ekrana Ekle) ve oradan aç.", desteksiz: 'Bu tarayıcı bildirimleri desteklemiyor.',
    engelli: '' }[d];
  return bolum('bildirim', 'Bildirimler', bildirimOzeti(), `${metin ? `<p class="soluk" style="margin-top:6px">${metin}</p>`
    : d === 'engelli' ? `<p class="soluk" style="margin-top:6px">Bildirim izni kapalı.</p><div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="izin-yardim">Nasıl açılır?</button></div>`
    : d === 'kapali' ? `<div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="bildirim-ac">${ik('zil')}Bu telefonda bildirimleri aç</button></div>`
    : `<div class="secimler">${TERCIHLER().map(([k, ad]) => `<label class="secim"><span>${ad}</span><input type="checkbox" role="switch" data-tercih="${k}" ${D.bildirim.tercih[k] ? 'checked' : ''}></label>`).join('')}</div>
       <button class="metin" data-is="bildirim-kapat">Bu telefonda bildirimleri kapat</button>`}`);
}
const bildirimOzeti = () => {
  const d = bildirimDurumu(), n = TERCIHLER().filter(([k]) => D.bildirim?.tercih?.[k]).length;
  return { ekle: 'Kapalı', kapali: 'Kapalı', engelli: 'İzin kapalı', desteksiz: 'Desteklenmiyor' }[d] || (n ? `Açık, ${n} tür` : 'Hepsi kapalı');
};

// ---------- Pencereler ----------

// Hareketler telefonun "Hareketi azalt" ayarına uyar; profildeki düğmeyle yalnızca bu uygulamada değiştirilebilir
const telefonAz = matchMedia('(prefers-reduced-motion: reduce)');
const azHareket = () => { const h = gorunum().hareket; return h ? h === 'kapali' : telefonAz.matches; };

// Afişine dokunulan film ya da kitabın penceresi o afişin içinden büyür, kapanınca oraya döner.
// Pencere, içindeki afiş dokunulan afişin tam üstüne gelecek kadar küçültülür ve yalnızca afişi görünecek biçimde kırpılır.
let kaynakAfis = null, donusAfisi = null, ucus = [];
const afisten = (d, is) => { kaynakAfis = d.querySelector('.afis') || d.closest('li, .film-ust')?.querySelector('.afis') || null; try { return is(); } finally { kaynakAfis = null; } };
const ucusuBitir = () => { ucus.forEach(a => a.cancel()); ucus = []; pencere.classList.remove('gidiyor'); };
function ucur(kaynak, geri) {
  const hedef = pencere.querySelector('.kunyeli .afis');
  if (!hedef || !kaynak?.isConnected || azHareket() || !pencere.animate) return;
  const k = kaynak.getBoundingClientRect(), h = hedef.getBoundingClientRect(), p = pencere.getBoundingClientRect();
  if (!k.width || k.bottom < 0 || k.top > innerHeight || h.top < p.top - 1 || h.bottom > p.bottom + 1) return;   // biri görünmüyorsa olduğu gibi açılır
  const o = k.width / h.width;
  const kucuk_ = { transformOrigin: '0 0', transform: `translate(${k.left - p.left - (h.left - p.left) * o}px, ${k.top - p.top - (h.top - p.top) * o}px) scale(${o})`,
    clipPath: `inset(${h.top - p.top}px ${p.right - h.right}px ${p.bottom - h.bottom}px ${h.left - p.left}px round 14px)` };
  const buyuk = { transformOrigin: '0 0', transform: 'none', clipPath: 'inset(-70px -70px -70px -70px round 30px)' };
  const zaman = { duration: geri ? 220 : 420, easing: geri ? 'cubic-bezier(.4, 0, .2, 1)' : 'cubic-bezier(.22, 1, .36, 1)', fill: 'both' };
  const a = pencere.animate(geri ? [buyuk, kucuk_] : [kucuk_, buyuk], zaman);
  ucus = [a];
  try { ucus.push(pencere.animate({ opacity: geri ? [1, 0] : [0, 1] }, { ...zaman, pseudoElement: '::backdrop' })); } catch { /* arka plan hemen gelir */ }
  return a.finished;
}
function pencereKapat() {
  if (pencere.classList.contains('gidiyor')) return;
  menuKapat(); ucusuBitir();
  let bitis = ucur(donusAfisi, true);
  if (!bitis && !azHareket() && pencere.animate) {   // afişten açılmadıysa geldiği gibi aşağı iner
    const zaman = { duration: 200, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'both' };
    ucus = [pencere.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(56px)', opacity: 0 }], zaman)];
    try { ucus.push(pencere.animate({ opacity: [1, 0] }, { ...zaman, pseudoElement: '::backdrop' })); } catch { /* arka plan hemen gider */ }
    bitis = ucus[0].finished;
  }
  if (!bitis) return pencere.close();
  pencere.classList.add('gidiyor');
  bitis.then(() => pencere.close(), () => {});
}

// Döndürdüğü söz, açılış hareketi bitince yerine gelir
function pencereAc(html) {
  const kaynak = pencere.open ? null : kaynakAfis;
  ucusuBitir();
  menuKapat();
  if (pencere.contains($('#bildirim'))) document.body.append($('#bildirim'));
  if (!pencere.open) donusAfisi = kaynak;
  pencere.classList.toggle('afisten', !!kaynak);
  pencere.innerHTML = `<button class="kapat yuvarlak" type="button" data-is="kapat" aria-label="Kapat">${ik('kapat')}</button><div class="pencere">${html}</div>`;
  if (!pencere.open) {
    pencere.showModal(); pencere.focus({ preventScroll: true });   // yoksa kapat düğmesi seçili gelir
    // Stil dosyasında olsaydı Hareketler düğmesi açılınca baştan oynardı
    if (!kaynak && !azHareket()) pencere.animate?.([{ transform: 'translateY(48px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
  pencere.scrollTop = 0;
  for (const a of pencere.querySelectorAll('textarea')) alaniUydur(a);
  sohbetleriKur(); fotolariGetir(); kapaklariBul();
  if (!kaynak) return;
  // Büyük afiş inene kadar listedeki küçüğü altında durur
  const kucukAfis = kaynak.querySelector('img');
  if (kucukAfis?.naturalWidth) pencere.querySelector('.kunyeli .afis > span')?.after(Object.assign(kucukAfis.cloneNode(), { loading: 'eager', decoding: 'sync' }));
  return ucur(kaynak)?.then(ucusuBitir, () => {});
}
const kayitBul = id => [D.haftanin, ...D.adaylar, ...D.izlenenler].find(x => x?.id === id);

const uyari = (baslik, metin) => `<div class="uyari">${ik('bilgi')}<div><b>${baslik}</b><p>${metin}</p></div></div>`;
const filmBilgisi = (imdb, f) => `<div class="kunyeli">${afis(imdb, f, 'medium')}<div>
    ${f.trAd ? `<p><b>${esc(f.ad)}</b></p>` : ''}<p>${kunye(f)}</p>
    ${f.yonetmen ? `<p><span class="soluk">Yönetmen</span><br>${esc(f.yonetmen)}</p>` : ''}
    ${f.yazar ? `<p><span class="soluk">Yazar</span><br>${esc(f.yazar)}</p>` : ''}
    ${f.oyuncular ? `<p><span class="soluk">Oyuncular</span><br>${esc(f.oyuncular)}</p>` : ''}
    <p>${kaynakLink(imdb, f)}</p></div></div>
  ${f.ozet ? `<p class="ozet" ${/^tt/.test(imdb) ? 'lang="en"' : ''}>${esc(f.ozet)}</p>` : ''}`;

function detayAc(id) {
  const k = kayitBul(id); if (!k) return;
  const aday = 'oyum' in k;
  pencereAc(`<h2 id="pencereBaslik">${esc(filmAdi(k.film))}</h2>${filmBilgisi(k.imdb, k.film)}
    <div class="oyuk alinti">${kisi(k.oneren)}<div><b>${esc(k.oneren)} önerdi</b>${k.aciklama ? `<p>${esc(k.aciklama)}</p>` : ''}</div></div>
    <div class="dugmeler">${aday
      ? `<button class="d" data-is="oy" data-id="${k.id}">${k.oyum ? 'Oyumu geri al' : 'Oy ver'}</button>
         ${k.benimOnerim || D.ben.yonetici ? `<button class="d ikinci" data-is="geri-cek" data-id="${k.id}">${k.benimOnerim ? 'Önerimi geri çek' : 'Adaylıktan çıkar'}</button>` : ''}`
      : `<button class="d" data-is="puan" data-id="${k.id}">${k.benim ? `Puanın ${k.benim.puan}, değiştir` : `${sz('İzledim', 'Bitirdim')}, puan ver`}</button>`}</div>
    ${!aday ? (k.puanlar ? `<div style="margin-top:28px">${puanListesi(k)}</div>` : '<p class="bilgi">Puanlar ve yorumlar, sen puan verince açılır.</p>') + (k === D.haftanin ? '' : sohbetKutusu(k.id, 'oyuk')) : ''}`);
  if (k.film.yazar && !ozetTamam(k.film)) eksikBul(k.imdb, k.film).then(({ o }) => { if (pencere.open && pencere.querySelector(`.d[data-id="${id}"]`)) ozetGoster(o); });
}

// Yazdıkça uzayan alan; sınıra yaklaşınca altında kalan harf sayısı belirir
const uzunAlan = (id, sinir, deger) => `<textarea id="${id}" maxlength="${sinir}" aria-describedby="${id}Kalan">${esc(deger)}</textarea><p class="kalan" id="${id}Kalan" hidden></p>`;
function alaniUydur(a) {
  a.style.height = 'auto'; a.style.height = a.scrollHeight + 'px';
  kalanYaz(a, document.getElementById(a.id + 'Kalan'));
}
function kalanYaz(a, k) {
  const kalan = a.maxLength - a.value.length;
  k.hidden = kalan > Math.min(100, a.maxLength / 4); k.textContent = kalan > 0 ? `${kalan} harf kaldı` : 'Sınıra geldin'; k.classList.toggle('dolu', kalan < 1);
}

function puanAc(id) {
  const k = kayitBul(id); if (!k) return;
  const p = k.benim?.puan || 0;
  pencereAc(`<h2 id="pencereBaslik">${esc(filmAdi(k.film))}</h2>
    <form data-form="puan" data-id="${k.id}" data-puan="${p}">
      <fieldset class="puan-sec" style="margin-top:18px"><legend>10 üzerinden puanın</legend><div>${Array.from({ length: 10 }, (_, i) =>
        `<button type="button" class="koltuk ${i < p ? 'dolu' : ''}" data-is="koltuk" data-n="${i + 1}" aria-pressed="${i + 1 === p}">${i + 1}</button>`).join('')}</div></fieldset>
      <label for="yorum">Yorumun <small>(isteğe bağlı, yalnızca puan verenler görür)</small></label>
      ${uzunAlan('yorum', 1000, k.benim?.yorum)}
      <div class="dugmeler"><button class="d" ${p ? '' : 'disabled'}>Puanı kaydet</button></div></form>`);
}

let onerilecek = null;
async function onerAc(id) {
  const kisa = arama.sonuc?.find(m => m.id === id);
  onerilecek = null;
  const acildi = pencereAc(`<h2 id="pencereBaslik">${esc(kisa?.name)}</h2><div class="kunyeli">${afis(id, { ad: kisa?.name }, 'medium')}<p class="soluk">Film bilgileri geliyor</p></div>`);
  let m = kisa;
  try { const y = await fetch(`${CINEMETA}/meta/movie/${id}.json`); if (y.ok) m = (await y.json()).meta || kisa; } catch { /* kısa bilgiyle devam */ }
  await acildi;
  if (!pencere.open || $('#pencereBaslik')?.textContent !== (kisa?.name || '')) return;
  const dizi = x => Array.isArray(x) ? x : x ? [x] : [];
  onerilecek = {
    imdb: id, ad: m.name, yil: String(m.releaseInfo || m.year || ''),
    sure: m.runtime ? String(m.runtime).replace(/\s*min$/, ' dk') : '',
    tur: dizi(m.genres || m.genre).slice(0, 3).map(t => TURLER[t] || t).join(', '),
    yonetmen: dizi(m.director).slice(0, 3).join(', '), oyuncular: dizi(m.cast).slice(0, 4).join(', '),
    ozet: m.description || '', imdbPuan: m.imdbRating ? String(m.imdbRating) : ''
  };
  const aday = D.adaylar.find(a => a.imdb === id);
  const secildi = [D.haftanin, ...D.izlenenler].some(a => a?.imdb === id);
  const dolu = D.adaylar.filter(a => a.benimOnerim).length >= D.kulup.oneriSiniri;
  pencereAc(`<h2 id="pencereBaslik">${esc(m.name)}</h2>${filmBilgisi(id, onerilecek)}
    ${aday ? uyari('Bu film zaten aday', aday.benimOnerim ? 'Sen önerdin.' : `${esc(aday.oneren)} önerdi, oy verebilirsin.`) + `<div class="dugmeler"><button class="d" data-is="detay" data-id="${aday.id}">Adayı gör</button></div>`
    : secildi ? uyari('Bu film önerilemez', 'Kulüp bu filmi daha önce seçti.')
    : dolu ? uyari('Öneri hakkın dolu', 'Bu filmi önermek için önce adaylardaki bir önerini geri çek.') + '<div class="dugmeler"><a class="d" href="#adaylar">Adaylara git</a></div>'
    : `<form data-form="oner">
        <label for="trAd">Türkçe adı <small>(isteğe bağlı)</small></label><input id="trAd" maxlength="200" autocomplete="off">
        <label for="neden">Neden bu film? <small>(isteğe bağlı)</small></label>${uzunAlan('neden', 280)}
        <div class="dugmeler"><button class="d">Bu filmi öner</button></div></form>`}`);
}

// Aramadan, linkten ya da elle gelen kitabın öneri penceresi
let kitapAcilis = 0;
async function kitapOnerAc(k) {
  const elle = !k, n = ++kitapAcilis;
  k = elle ? { id: '', ad: arama.sonuc?.length ? '' : arama.link ? '' : arama.q.trim(), yazar: '' } : { ...k };
  onerilecek = k;
  const ciz_ = () => {
    const v = !elle && kitapVar(k), dolu = D.adaylar.filter(a => a.benimOnerim).length >= D.kulup.oneriSiniri;
    const alanlar = `<label for="kAd">Kitabın adı</label><input id="kAd" required maxlength="200" autocomplete="off" value="${esc(k.ad)}">
      <label for="kYazar">Yazarı</label><input id="kYazar" required maxlength="200" autocomplete="off" value="${esc(k.yazar)}">
      <label class="d ikinci foto"><input id="kFoto" type="file" accept="image/*">${ik('foto')}<span>${k.kapak || k.kapakVeri ? 'Başka kapak fotoğrafı' : 'Kapağın fotoğrafını ekle'}</span></label>`;
    pencereAc(`<h2 id="pencereBaslik">${elle ? 'Kitabı elle ekle' : esc(k.ad)}</h2>
      ${elle ? '<div id="kOnizleme"></div>' : filmBilgisi(k.id, k)}
      ${v && 'oyum' in v ? uyari('Bu kitap zaten aday', v.benimOnerim ? 'Sen önerdin.' : `${esc(v.oneren)} önerdi, oy verebilirsin.`) + `<div class="dugmeler"><button class="d" data-is="detay" data-id="${v.id}">Adayı gör</button></div>`
      : v ? uyari('Bu kitap önerilemez', 'Kulüp bu kitabı daha önce seçti.')
      : dolu ? uyari('Öneri hakkın dolu', 'Bu kitabı önermek için önce adaylardaki bir önerini geri çek.') + '<div class="dugmeler"><a class="d" href="#adaylar">Adaylara git</a></div>'
      : `<form data-form="oner">${elle || !k.yazar ? alanlar : ''}
          <label for="neden">Neden bu kitap? <small>(isteğe bağlı)</small></label>${uzunAlan('neden', 280)}
          ${elle || !k.yazar ? '' : `${acilir('Bilgi ya da kapak yanlışsa düzelt', alanlar, 'duzelt')}`}
          <div class="dugmeler"><button class="d">Bu kitabı öner</button></div></form>`}`);
  };
  ciz_();
  // Pencere hâlâ açıksa yalnızca eksikler eklenir; yazılmakta olan metne dokunulmaz
  const acik = () => n === kitapAcilis && pencere.open && onerilecek === k;
  if (elle) return;
  // Kapak yoksa ya da kataloglarda Türkçe açıklama çıkmazsa geniş aramaya bakılır; bulunanlar öneriyle birlikte kaydedilir
  const eksik = !!$('#neden') && !!k.yazar, tamamla = async () => {
    const { k: u, o } = await eksikBul(k.id, k);
    if (!acik()) return;
    if (u && !k.kapak && !k.kapakVeri) { k.kapak = u; kapakGoster(k.id, u); }
    if (o && !ozetTamam(k)) { k.ozet = o; ozetGoster(o); }
  };
  if (eksik && !k.kapak) tamamla();
  if (k.id.startsWith('k') && ozetTamam(k)) return;   // açıklaması zaten gelmiş
  const ozet = await KITAP.ozetBul(k).catch(() => '');
  if (!acik()) return;
  if (ozet && !ozetTamam(k)) { k.ozet = ozet; ozetGoster(ozet); }
  if (eksik && !ozetTamam(k)) tamamla();
}

const davetLinki = () => `${location.origin}${location.pathname}#davet=${D.kulup.davet}`;

const sayac = (id, ad, n) => `<div><label id="${id}L">${ad}</label><div class="sayac" role="group" aria-labelledby="${id}L">
  <button type="button" data-is="sayac" data-n="-1" aria-label="Azalt">−</button><output id="${id}">${n}</output><button type="button" data-is="sayac" data-n="1" aria-label="Artır">+</button></div></div>`;

// Ayarların açılıp kapanan bölümleri: biri açılınca öteki kapanır, başlığın sağında kısa özeti durur
let acikBolum = '';
const bolum = (id, ad, ozet, ic) => `<section class="bolum ${acikBolum === id ? 'acik' : ''}" data-bolum="${id}"><h3><button type="button" data-is="bolum" aria-expanded="${acikBolum === id}" aria-controls="b-${id}"><span>${ad}</span><span class="bolum-ozet">${ozet}</span></button></h3>
    <div class="govde" id="b-${id}"><div><div>${ic}</div></div></div></section>`;
// Tek başına duran açılır bölüm
const acilir = (ad, ic, sinif) => `<section class="bolum tek ${sinif}"><h3><button type="button" data-is="acilir" aria-expanded="false"><span>${ad}</span><span class="bolum-ozet"></span></button></h3>
    <div class="govde"><div><div>${ic}</div></div></div></section>`;
const ozetYaz = (id, metin) => { const o = pencere.querySelector(`[data-bolum=${id}] .bolum-ozet`); if (o) o.textContent = metin; };
function bolumSec(id) {
  acikBolum = acikBolum === id ? '' : id;
  for (const b of pencere.querySelectorAll('.bolum')) {
    const acik = b.dataset.bolum === acikBolum;
    b.classList.toggle('acik', acik); b.querySelector('h3 button').setAttribute('aria-expanded', acik);
  }
  // Üstteki bölüm kapanınca açılan yukarı kayar; hareket bitince başlığı ve sığdığı kadar içi görünür kalsın
  if (acikBolum) setTimeout(() => {
    const b = pencere.querySelector('.bolum.acik')?.getBoundingClientRect(), p = pencere.getBoundingClientRect();
    if (!b) return;
    const ust = b.top - p.top - 66, fark = ust < 0 ? ust : Math.min(b.bottom - p.bottom + 14, ust);   // 66: kapat düğmesinin altı
    if (ust < 0 || fark > 0) pencere.scrollBy({ top: fark, behavior: azHareket() ? 'auto' : 'smooth' });
  }, azHareket() ? 0 : 380);
}

// istenen verilmezse: yeniden çizimde açık bölüm açık kalır, ilk açılışta yalnızca bildirimi kapalı olana Bildirimler açık gelir
function profilAc(istenen) {
  const k = D.kulup, y = D.ben.yonetici;
  if (istenen) acikBolum = istenen;
  else if (!pencere.open || !pencere.querySelector('.bolum')) acikBolum = ['kapali', 'engelli', 'ekle'].includes(bildirimDurumu()) ? 'bildirim' : '';
  pencereAc(`<h2 id="pencereBaslik">${esc(k.ad)}</h2>
    <h3>Davet kodu</h3>
    <div class="kod-satir"><span class="kod">${esc(k.davet)}</span><button class="d kucuk" data-is="davet">${ik('paylas')}Linki paylaş</button></div>
    <div class="bolumler">${bildirimAyari()}
    ${bolum('gorunum', 'Görünüm', gorunumOzeti(), `<div class="ray" role="group" aria-label="Görünüm"><button type="button" data-is="tema" aria-label="Açık ya da koyu temaya geç">${ik('tema')}</button>
      ${camKutu('zemin', 'zeminler', 'Zemin', ZEMINLER.map(([id, ad]) => `<button type="button" data-is="zemin" data-z="${id}" title="${ad()}" aria-label="Zemin: ${ad()}"><i class="r-${id}"></i></button>`), ZEMINLER.findIndex(([id]) => id === (gorunum().zemin || 'tas')))}</div>
    <div class="secimler"><label class="secim"><span>Hareketler<small>${telefonAz.matches ? 'Cihazının “Hareketi azalt” ayarı açık. Bu düğmeyle yalnızca burada açabilirsin.' : 'Kapatırsan cam geçişleri ve pencere hareketleri durur'}</small></span><input type="checkbox" role="switch" id="hareket" ${azHareket() ? '' : 'checked'}></label></div>`)}
    ${bolum('uyeler', 'Üyeler', `${D.uyeler.length} kişi`, `<ul class="uyeler">${D.uyeler.map(u => {
      const kurucu = u.id === D.uyeler.find(x => x.yonetici)?.id, islem = y && u.id !== D.ben.id && !kurucu;
      return `<li data-uye-satir="${u.id}">${kisi(u.ad)}<span>${esc(u.ad)}${u.id === D.ben.id ? ' (sen)' : ''}${u.yonetici ? `<br><span class="soluk kucuk-yazi">${kurucu ? 'Kurucu yönetici' : 'Yönetici'}</span>` : ''}</span>${
        islem ? `<button class="uc-nokta" type="button" data-is="menu" data-menu="uye" data-id="${u.id}" aria-label="${esc(u.ad)} için seçenekler" aria-expanded="false">${ik('nokta')}</button>` : ''}</li>`;
    }).join('')}</ul>`)}
    ${bolum('kurallar', 'Oylama ve kurallar', D.kapanis ? kapanisYazi().replace(/'.*/, '').replace(/^./, c => c.toLocaleUpperCase('tr')) : 'Tarih seçilmedi', `<p class="soluk">${k.donem === 'elle' ? `${D.kapanis ? `Bu oylama ${kapanisYazi()} biter. ` : ''}Her oylamanın biteceği tarihi yönetici seçer.`
      : `Oylama ${{ hafta: `her ${GUNLER[k.gun]}`, ay: `her ayın son ${GUN_IYELIK[k.gun]}` }[k.donem] || `iki haftada bir, ${GUNLER[k.gun]}`} ${saatYaz(k.saat)}'${SAAT_EKI[k.saat]} biter.`} Herkesin ${k.oySiniri} oyu ve aynı anda ${k.oneriSiniri} önerisi olabilir. Eşitlikte, ${sz('filmi', 'kitabı')} en uzun süredir seçilmeyen üyenin önerisi kazanır. ${k.bekleme} oylamada seçilmeyen ${sz('film', 'kitap')} listeden düşer.</p>`)}
    ${y ? bolum('yonetim', 'Yönetim', 'Ayarlar, oylama', `<form data-form="ayar">
      <label for="aAd">Kulüp adı</label><input id="aAd" maxlength="40" value="${esc(k.ad)}">
      ${secici('aDonem', `Yeni ${sz('film', 'kitap')} ne sıklıkta seçilsin?`, [['hafta', 'Her hafta'], ['iki_hafta', 'İki haftada bir'], ['ay', 'Her ay'], ['elle', 'Tarihi ben seçeceğim']], k.donem)}
      <div class="ikili"><div data-elle="0" ${k.donem === 'elle' ? 'hidden' : ''}>${secici('aGun', 'Kapanış günü', [1, 2, 3, 4, 5, 6, 0].map(g => [g, GUNLER[g]]), k.gun)}</div>
      <div data-elle="1" ${k.donem === 'elle' ? '' : 'hidden'}><label for="aTarih">Bitiş tarihi</label><input id="aTarih" type="date" min="${gunKodu(Date.now() + saatFarki)}" max="${gunKodu(Date.now() + 364 * 864e5)}" value="${D.kapanis ? gunKodu(D.kapanis) : ''}"></div>
      <div>${secici('aSaat', 'Saati', Array.from({ length: 24 }, (_, n) => [n, saatYaz(n)]), k.saat)}</div>
      <p class="soluk kucuk-yazi" data-elle="1" style="grid-column:1/-1;margin-top:10px" ${k.donem === 'elle' ? '' : 'hidden'}>Oylama bu tarihte biter ve yenisi başlar. Yenisinin tarihini yine sen seçersin; seçene kadar oylama açık kalır.</p>
      ${sayac('aOy', 'Kişi başı oy', k.oySiniri)}${sayac('aOneri', 'Kişi başı öneri', k.oneriSiniri)}</div>
      <div class="dugmeler"><button class="d">Ayarları kaydet</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="simdi_kapat" data-onay="Emin misin? Geri alınamaz">Oylamayı şimdi bitir</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="davet_yenile" data-onay="Eski link çalışmaz olacak, yenile">Davet kodunu yenile</button></div></form>`) : ''}
    ${bolum('kulupler', 'Kulüpler ve çıkış', '', `${D.kurabilir ? `<p class="soluk">Kendi davet linki, üyeleri ve kuralları olan ayrı bir kulüp açar. Film kulübündekiler kendiliğinden eklenmez, haberleri de olmaz.</p>
      <div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="kitap-kur" data-onay="Açmak için yeniden dokun">${ik('kitap')}Kitap kulübünü aç</button></div><hr>` : ''}<p class="soluk">Elinde başka bir kulübün davet kodu varsa bu uygulamadan ona da girebilirsin.</p>
    <div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="katil-ac">Davet koduyla katıl</button>
    <button class="metin sil" data-is="cikis" data-onay="Çıkmak için yeniden dokun">${kulupler.length > 1 ? 'Bu telefonda bu kulüpten çık' : 'Bu telefondan çıkış yap'}</button></div>`)}</div>`);
  gorunumUygula();
}

// ---------- Görünüm ----------

const ZEMINLER = [['tas', () => 'Taş'], ['kahve', () => 'Kahve'], ['gok', () => 'Günün saati'], ['afis', () => sz('Seçilen filmin afişi', 'Seçilen kitabın kapağı')]];
const gorunum = () => { try { return JSON.parse(yazar.oku('fk_gorunum')) || {}; } catch { return {}; } };
const koyuMu = g => g.tema === 'dark' || (g.tema !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const gokRenkleri = h => h >= 21 || h < 5 ? ['#0c1030', '#3a2a7a', '#14407a', '#5a2a6e', '#07091c'] : h < 8 ? ['#ffb49a', '#c8a6ff', '#8fc6ff', '#ffd8a8', '#e9b8c8']
  : h < 17 ? ['#5fb0ff', '#a6ecff', '#b7a0ff', '#ffd2e2', '#8fbff5'] : ['#6a45ff', '#d04fd8', '#ff7d98', '#2f6df2', '#7b4fe0'];
const gorunumOzeti = () => { const g = gorunum(); return `${(ZEMINLER.find(([id]) => id === g.zemin) || ZEMINLER[0])[1]()}, ${koyuMu(g) ? 'koyu' : 'açık'}${azHareket() ? ', hareketsiz' : ''}`; };
function gorunumUygula() {
  const g = gorunum(), r = document.documentElement, film = D?.haftanin && kapakUrl(D.haftanin.imdb, D.haftanin.film, 'medium');
  if (g.tema) r.dataset.theme = g.tema; else delete r.dataset.theme;
  if (film) r.style.setProperty('--afis', `url("${film}")`); else r.style.removeProperty('--afis');
  r.dataset.hareket = azHareket() ? 'kapali' : 'acik';
  const secili = ZEMINLER.some(([id]) => id === g.zemin) ? g.zemin : 'tas';
  const etkin = secili === 'afis' && !film ? 'tas' : secili;   // henüz haftanın filmi yoksa
  // Taş ve kahve zeminde seçilen filmin ya da kitabın renkleri sayfanın üstüne hafifçe yansır
  r.className = 'zemin-' + etkin + (film && ['tas', 'kahve'].includes(etkin) ? ' yansima' : '');
  gokRenkleri(new Date().getHours()).forEach((v, i) => r.style.setProperty('--gok' + i, v));
  $('meta[name=theme-color]').content = koyuMu(g) ? '#3a332d' : etkin === 'kahve' ? '#f3e6d5' : '#eeeae3';
  for (const b of document.querySelectorAll('[data-z]')) b.setAttribute('aria-pressed', b.dataset.z === secili);
  ozetYaz('gorunum', gorunumOzeti()); camlariBagla();
}
function gorunumDegistir(yeni) {
  const is = () => { yazar.yaz('fk_gorunum', JSON.stringify({ ...gorunum(), ...yeni })); gorunumUygula(); };
  if ('hareket' in yeni) { yazar.yaz('fk_gorunum', JSON.stringify({ ...gorunum(), ...yeni })); document.documentElement.dataset.hareket = azHareket() ? 'kapali' : 'acik'; ozetYaz('gorunum', gorunumOzeti()); return; }   // zemin yeniden çizilmesin
  if (document.startViewTransition && !azHareket()) document.startViewTransition(is); else is();
}

// ---------- Giriş ----------

const linkKodu = () => decodeURIComponent((location.hash.match(/^#davet=(.+)/) || [])[1] || '').trim().toUpperCase();
const girisFormu = (kod, ad, dugme) => `<form data-form="giris">
      <label for="gKod">Davet kodu</label><input id="gKod" required autocapitalize="characters" autocomplete="off" value="${esc(kod)}">
      <label for="gAd">Adın</label><input id="gAd" required maxlength="24" autocomplete="nickname" value="${esc(ad)}">
      <label for="gPin">4 haneli PIN</label>
      <input id="gPin" required type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" aria-describedby="gPinNot">
      <p id="gPinNot" class="soluk kucuk-yazi" style="margin-top:8px">İlk girişte kendin belirle. Başka telefondan girerken aynısını yaz.</p>
      <p class="hata" role="alert" hidden></p>
      <div class="dugmeler"><button class="d">${dugme}</button></div></form>`;

function girisCiz() {
  $('#alt').hidden = true; gorunumUygula(); kimlikUygula('film');
  const kod = linkKodu() || yazar.oku('fk_davet') || '';
  icerik.innerHTML = `<div class="sayfa"><header class="kart bas"><span class="yuvarlak" id="gSimge">${ik('bilet')}</span><div><h1 id="gBaslik">Film Kulübü</h1><p id="gAlt">Öner, oyla, izle, puanla</p></div></header>
    <section class="kart">${girisFormu(kod, '', 'Kulübe gir')}</section>
    ${acilir('Ana ekrana ekle', `<p class="soluk">iPhone: Safari'de Paylaş düğmesi, sonra Ana Ekrana Ekle. Ana ekrandan ilk açılışta aynı kod, ad ve PIN'le bir kez daha girersin.</p>
      <p class="soluk" style="margin-top:8px">Android: Chrome menüsü, sonra Ana ekrana ekle.</p>`, 'kart')}</div>`;
  // Davet linki hangi kulübünse sayfa onun adını gösterir
  if (kod) cagir('fk_davet', { p_davet: kod }).then(k => {
    if (!k || !$('#gBaslik')) return;
    $('#gBaslik').textContent = k.ad; kimlikUygula(k.tip, k.ad);
    if (k.tip === 'kitap') { $('#gSimge').innerHTML = ik('kitap'); $('#gAlt').textContent = 'Öner, oyla, oku, puanla'; }
  }).catch(() => {});
}

// Zaten bir kulüpteyken başka kulübe katılma
function katilAc(kod = '') {
  pencereAc(`<h2 id="pencereBaslik">Başka kulübe katıl</h2><p class="soluk" id="kAciklama" style="margin-top:8px">Her kulübün üyeliği ayrıdır. Katılınca iki kulüp arasında üstteki düğmeyle geçersin.</p>${girisFormu(kod, D?.ben.ad || '', 'Katıl')}`);
  if (kod) cagir('fk_davet', { p_davet: kod }).then(k => { if (k && $('#kAciklama')) $('#pencereBaslik').textContent = `${k.ad} daveti`; }).catch(() => {});
}
// Davet linki: girilmiş bir kulübünse ona geçer, değilse katılma penceresi açar
function davetiIsle(kod) {
  if (!kod) return;
  history.replaceState(null, '', location.pathname + '#hafta');
  const k = kulupler.find(x => x.davet === kod);
  if (!k) katilAc(kod); else if (k.id !== aktif) kulupSec(k.id);
}
async function kulubeGir(y, kod) {
  const id = y.kulup ?? 1;
  if (D) onbellek.set(aktif, D);
  kulupler = [...kulupler.filter(k => k.id !== id), { id, tip: y.tip || 'film', ad: '', davet: kod, token: y.token }].sort((a, b) => a.id - b.id);
  aktif = id; token = y.token; D = null; onbellek.delete(id); eslenen.delete(id); sonSayfa = '';
  yazar.yaz(ozel('fk_bildirim_kapali'), null);
  kulupleriYaz();
  history.replaceState(null, '', location.pathname);
  if (pencere.open) pencere.close();
  await yenile();
}

// Ana ekrana eklenirken görünen ad: yalnızca kitap kulübünde olan telefonda kitap; simge iki kulüpte de ortaktır
function kimlikUygula(tip, ad) {
  const kitap = tip === 'kitap';
  if ($('link[rel=manifest]').getAttribute('href') === (kitap ? 'kitap.webmanifest' : 'manifest.webmanifest')) return;
  $('link[rel=manifest]').href = kitap ? 'kitap.webmanifest' : 'manifest.webmanifest';
  $('meta[name=apple-mobile-web-app-title]').content = kitap ? ad || 'Kitap Kulübü' : 'Film Kulübü';
  document.title = kitap ? ad || 'Kitap Kulübü' : 'Film Kulübü';
}

// ---------- Yönlendirme ve olaylar ----------

const SAYFALAR = { hafta: haftaCiz, adaylar: adaylarCiz, oner: onerCiz, izlenenler: izlenenlerCiz };
const sayfa = () => SAYFALAR[location.hash.slice(1)] ? location.hash.slice(1) : 'hafta';
let sonSayfa = '';

// ---------- Cam seçim ----------
// Alt menü, Film/Kitap geçişi, arşiv sıralaması ve zemin seçimi aynı camı kullanır: [data-cam] taşıyan kutunun içindeki
// seçili öğenin arkasında durur. Seçim değişince gidilen yöndeki kenarı önce, arkası sonra varır; yolda uzayıp toparlanır.
// Parmak değince o öğeye gelip şişer ve merceğe dönüşür, sürüklenince parmağı izler, kalkınca öğe seçilir.
// Mercek: kutunun büyütülmüş ve kenarlarda bükülmüş bir kopyası. Yöntem: github.com/leefanv/liqui-design (MIT)
const CAM_SURE = 520, MERCEK = 1.14, SISME = 1.09;
const camHtml = '<span class="cam" aria-hidden="true"><span class="mercek"><span class="buk"><span class="kes"><span class="kopya"></span></span></span></span></span>';
const camKutu = (ad, sinif, etiket, dugmeler, secili) => `<div class="${sinif}" data-cam="${ad}" style="--adet:${dugmeler.length};--n:${Math.max(0, secili)}" role="group" aria-label="${etiket}">${camHtml}${dugmeler.join('')}</div>`;
const camlar = new Map();   // sayfa yeniden çizilince kutular değişir, camın hâli burada kalır
let tutus = null, camNesli = 0;
const camSecili = c => c.ogeler.findIndex(o => o.getAttribute('aria-pressed') === 'true' || o.hasAttribute('aria-current'));

// Camın hâli: x sol kenarı, gx ve gy enine ve boyuna uzaması, m içindekinin büyütmesi. h boşsa cam seçili öğede dinleniyordur.
const camBoy = c => c.kutu.clientHeight - 2 * c.pay;
const camEn = c => c.kutu.clientWidth && (c.kutu.clientWidth - 2 * c.pay - (c.ogeler.length - 1) * c.ara) / c.ogeler.length;   // dinlenirkenki eni
const camDinlenme = (c, i) => ({ x: i * (camEn(c) + c.ara), gx: 1, gy: 1, m: 1 });
const camSisme = w => 1 + Math.min(SISME - 1, 8 / w);   // geniş camlar enine en çok 8 piksel şişer, ekran kenarına değmesin
const camSismis = (c, i) => { const w = camEn(c), gx = camSisme(w); return { x: i * (w + c.ara) - w * (gx - 1) / 2, gx, gy: SISME, m: MERCEK }; };
const camHali = c => c.h || camDinlenme(c, c.n);
const tam = v => Math.round(v * devicePixelRatio) / devicePixelRatio;   // yarım piksele düşen cam bulanık ve kayık çiziliyor
function camKoy(c, h) {
  c.h = h;
  // Cam ölçeklenmez, gerçekten genişler: Safari ölçeklenen camda bükmenin içini kaydırıyor, köşeler de böyle yuvarlak kalıyor
  const w = camEn(c), b = camBoy(c), en = tam(h.gx * w), boy = tam(h.gy * b), s = c.cam.style, x = tam(h.x + (h.gx * w - en) / 2);
  s.width = en + 'px'; s.height = boy + 'px'; s.transform = `translate(${x}px, ${tam((b - boy) / 2)}px)`;
  if (!c.mercekli) return;
  // Cam nereye gitse, uzasa da kopya kutunun üstünde durur ve camın ortasından büyür
  const k = c.kopya.style;
  k.width = c.kutu.clientWidth - 2 * c.pay + 'px'; k.height = b + 'px';
  k.left = (en / 2 - (x + en / 2) * h.m).toFixed(2) + 'px'; k.top = ((boy - b * h.m) / 2).toFixed(2) + 'px'; k.transform = `scale(${h.m.toFixed(4)})`;   // translate olursa Safari süzgeçte kopyayı çizmiyor
  mercekBoyu(c, en, boy);
}
function camDinlen(c) {
  c.no++; c.h = null; c.mercekli = false;
  c.kutu.classList.remove('mercekli'); c.kopya.replaceChildren(); c.cam.style.width = c.cam.style.height = c.cam.style.transform = ''; c.kutu.style.setProperty('--n', c.n);
}
// Cam şimdiki hâlinden hedefe uzayarak gider. kal verilirse orada öyle durur, verilmezse seçili öğede dinlenir.
function camGit(c, hedef, kal, sure = CAM_SURE) {
  const ilk = camHali(c), w = camEn(c), no = ++c.no, bas = performance.now();
  if (azHareket() || !w) return kal ? camKoy(c, hedef) : camDinlen(c);
  const yavasla = t => 1 - (1 - t) ** 3, ara = (a, b, o) => a + (b - a) * o, sag = hedef.x > ilk.x;
  const on = t => yavasla(Math.min(1, t / .5)), arka = t => { const u = Math.max(0, (t - .14) / .86); return yavasla(u) + Math.sin(u * Math.PI) * .05 * u; };
  const adim = () => {
    if (no !== c.no) return;
    const t = Math.min(1, (performance.now() - bas) / sure);
    if (t === 1) return kal ? camKoy(c, hedef) : camDinlen(c);
    const x = ara(ilk.x, hedef.x, (sag ? arka : on)(t)), y = ara(ilk.x + ilk.gx * w, hedef.x + hedef.gx * w, (sag ? on : arka)(t));
    const kabar = c.mercekli && !kal ? Math.sin(Math.min(1, t * 1.15) * Math.PI) : 0;   // kısa dokunuşta da mercek yolda bir an açılır
    camKoy(c, { x, gx: (y - x) / w, gy: ara(ilk.gy, hedef.gy, on(t)) + .06 * kabar, m: ara(ilk.m, hedef.m, on(t)) + .1 * kabar });
    requestAnimationFrame(adim);
  };
  adim();
}

// Çizimden sonra çağrılır: yeni kutuları tanır, süren hareketi yeni kutuda sürdürür, seçimi değişenin camını yürütür
function camlariBagla() {
  camNesli++;
  for (const kutu of document.querySelectorAll('[data-cam]')) {
    const ad = kutu.dataset.cam, c = camlar.get(ad) || { n: -1, no: 0, h: null, mercekli: false, nesil: 0, lastik: 0 }, yeni = c.kutu !== kutu;
    camlar.set(ad, c);
    const surekli = c.nesil === camNesli - 1; c.nesil = camNesli;   // ekranda kesintisiz duruyorsa hareketle, yeni geldiyse doğrudan
    if (yeni) {
      const s = getComputedStyle(kutu);
      Object.assign(c, { kutu, cam: kutu.querySelector('.cam'), kopya: kutu.querySelector('.kopya'), pay: parseFloat(s.getPropertyValue('--pay')), ara: parseFloat(s.getPropertyValue('--ara')) });
      c.ogeler = [...kutu.querySelectorAll(':scope > :is(a, button)')];
      if (!surekli) { c.h = null; c.mercekli = false; c.no++; }
      if (c.mercekli) mercekDoldur(c);
      if (c.h) camKoy(c, c.h);
      if (c.lastik) lastikKoy(c, c.lastik);
    }
    const n = camSecili(c);
    if (n === c.n) c.bekliyor = false;
    else if (n >= 0 && !(c.bekliyor && !yeni)) {   // bekliyor: seçim dokunuşla yapıldı, sayfa henüz eskisi
      const ilk = camHali(c); c.bekliyor = false;
      const oynat = surekli && c.n >= 0; c.n = n;
      if (oynat && tutus?.c !== c) { camKoy(c, ilk); kutu.style.setProperty('--n', n); camGit(c, camDinlenme(c, n)); }
    }
    if (!c.h) kutu.style.setProperty('--n', Math.max(0, c.n));
  }
}

// Kenarlarda içeri doğru büken harita: kırmızı yatay, yeşil düşey kaymayı, mavi de bükülen kenarı taşır. Her cam boyu için bir kez çizilir, cam uzadıkça onunla esner.
// Bükme noktaları yumuşatmadan taşıyor; kenar bu yüzden hafifçe bulanıklaştırılır, ortası keskin kalır.
// Safari süzgeçten önce taşanı kesmezse ölçüyü taşan kısımdan başlatıp içeriği kaydırıyor; .kes bunun için.
const mercekler = new Map();
function mercekHazirla(c) {
  const w = Math.round(camEn(c)), b = Math.round(camBoy(c)), ad = `mercek-${c.kutu.dataset.cam}`, boy = `${w}-${b}`;
  if (!w || b < 1) return '';
  if (mercekler.get(ad)?.boy === boy) return ad;
  const t = document.createElement('canvas'), K = 3, W = w * K, B = b * K; t.width = W; t.height = B;
  const cz = t.getContext('2d'), v = cz.createImageData(W, B), r = b / 2, KENAR = 11;
  for (let y = 0; y < B; y++) for (let x = 0; x < W; x++) {
    const px = (x + .5) / K, py = (y + .5) / K, nx = px - Math.max(r, Math.min(w - r, px)), ny = py - r, u = Math.hypot(nx, ny) || 1;
    const g = Math.max(0, Math.min(1, 1 - (r - u) / KENAR)) ** 2, n = (y * W + x) * 4;
    v.data[n] = 127.5 - nx / u * g * 127; v.data[n + 1] = 127.5 - ny / u * g * 60; v.data[n + 2] = 255 * Math.min(1, g * 12); v.data[n + 3] = 255;
  }
  cz.putImageData(v, 0, 0);
  const adres = t.toDataURL(), resim = new Image(); resim.src = adres;   // ilk dokunuşta hazır olsun
  document.getElementById(ad)?.closest('svg').remove();
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" aria-hidden="true" style="position:absolute;pointer-events:none"><filter id="${ad}" x="0" y="0" width="${w}" height="${b}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feImage href="${adres}" x="0" y="0" width="${w}" height="${b}" preserveAspectRatio="none" result="harita"/><feDisplacementMap in="SourceGraphic" in2="harita" scale="7" xChannelSelector="R" yChannelSelector="G" result="bukuk"/>
    <feGaussianBlur in="bukuk" stdDeviation=".45" result="yumusak"/><feColorMatrix in="harita" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0" result="kenar"/>
    <feComposite in="yumusak" in2="kenar" operator="in" result="dis"/><feComposite in="bukuk" in2="kenar" operator="out" result="orta"/><feComposite in="dis" in2="orta" operator="arithmetic" k2="1" k3="1"/></filter></svg>`);
  const suzgec = document.getElementById(ad);
  mercekler.set(ad, { boy, resim, parcalar: [suzgec, suzgec.firstElementChild] });
  return ad;
}
function mercekBoyu(c, en, boy) {
  for (const p of mercekler.get(`mercek-${c.kutu.dataset.cam}`)?.parcalar || []) { p.setAttribute('width', en); p.setAttribute('height', boy); }
}
function mercekDoldur(c) {
  const suzgec = mercekHazirla(c);
  c.kopya.closest('.buk').style.filter = suzgec ? `url(#${suzgec})` : '';
  c.kopya.replaceChildren(...c.ogeler.map(a => { const k = document.createElement('span'); k.className = 'sekme ' + a.className; k.append(...[...a.childNodes].map(x => x.cloneNode(true))); return k; }));
  c.kutu.classList.add('mercekli');
}

const camParmak = (c, e) => { const k = c.kutu.getBoundingClientRect(); return (e.clientX - k.left) / (k.width / c.kutu.offsetWidth) - c.pay; };
const camYakin = (c, x) => Math.max(0, Math.min(c.ogeler.length - 1, Math.floor((x + c.ara / 2) / (camEn(c) + c.ara))));
const camUzerinde = (c, i) => { c.kutu.classList.toggle('surukleniyor', i != null); c.ogeler.forEach((a, n) => a.classList.toggle('uzerinde', n === i)); };
document.addEventListener('pointerdown', e => {
  const kutu = e.target.closest?.('[data-cam]'), c = kutu && camlar.get(kutu.dataset.cam);
  if (!c || c.kutu !== kutu || tutus || !e.isPrimary || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const x = camParmak(c, e);
  tutus = { c, id: e.pointerId, bas: e.clientX, x, sira: camYakin(c, x), suruyor: false };
  kutu.setPointerCapture(e.pointerId);
  if (!azHareket() && !c.mercekli) { const h = { ...camHali(c), m: 1 }; c.mercekli = true; mercekDoldur(c); camKoy(c, h); }
  camUzerinde(c, tutus.sira);
  if (!azHareket()) camGit(c, camSismis(c, tutus.sira), true, 380);
});
document.addEventListener('pointermove', e => {
  const t = tutus;
  if (!t || e.pointerId !== t.id) return;
  const c = t.c; t.x = camParmak(c, e);
  if (t.suruyor || Math.abs(e.clientX - t.bas) < 8) return;
  t.suruyor = true; c.no++;
  const h = camHali(c), w = camEn(c), az = azHareket();
  let orta = h.x + h.gx * w / 2;
  const adim = () => {
    if (tutus !== t) return;
    const uc = (c.ogeler.length - 1) * (w + c.ara) + w / 2, hedef = Math.max(w / 2, Math.min(uc, t.x)), fark = hedef - orta;
    orta += az ? fark : fark * .5;
    lastikKoy(c, az ? 0 : c.lastik + (lastikOlc(t.x - hedef) - c.lastik) * .4);
    const gx = az ? 1 : camSisme(w) + Math.min(.34, 32 / w, Math.abs(fark) * .007);
    camKoy(c, { x: orta - gx * w / 2, gx, gy: az ? 1 : SISME - Math.min(.06, Math.abs(fark) * .001), m: az ? 1 : MERCEK });
    const n = camYakin(c, hedef); if (n !== t.sira) camUzerinde(c, t.sira = n);
    requestAnimationFrame(adim);
  };
  adim();
});
// Parmak ilk ya da son öğenin ötesine geçince kutu o yana lastik gibi esner, bırakınca yaylanarak toparlanır
const LASTIK = 18, lastikOlc = a => Math.sign(a) * LASTIK * (1 - 1 / (Math.abs(a) * .55 / LASTIK + 1));
function lastikKoy(c, l) {
  c.lastik = Math.abs(l) < .05 ? 0 : l;
  const s = c.kutu.style, W = c.kutu.offsetWidth, uzama = Math.abs(c.lastik) * .75;   // karşı uç yerinde kalır
  if (c.lastik && !W) return;   // gizliyken esnetilmez, ama toparlanması yazılır
  s.scale = c.lastik ? `${(1 + uzama / W).toFixed(5)} ${(1 - uzama * .004).toFixed(5)}` : ''; s.translate = c.lastik ? `${(Math.sign(c.lastik) * uzama / 2).toFixed(2)}px` : '';
}
function lastikBirak(c) {
  const l = c.lastik, bas = performance.now();
  if (!l) return;
  if (azHareket() || !c.kutu.isConnected) return lastikKoy(c, 0);
  const adim = () => {
    if (tutus?.c === c && tutus.suruyor) return;
    if (!c.kutu.isConnected) return lastikKoy(c, 0);
    const t = (performance.now() - bas) / 1000;
    lastikKoy(c, t > .6 ? 0 : l * Math.exp(-t * 8) * Math.cos(t * 21));
    if (t <= .6) requestAnimationFrame(adim);
  };
  adim();
}
let yutmaBitis = 0;
addEventListener('click', d => {
  if (performance.now() < yutmaBitis && d.target.closest?.('[data-cam]')) { d.preventDefault(); d.stopPropagation(); }
}, true);
function camBirak(e) {
  const t = tutus;
  if (!t || e.pointerId !== t.id) return;
  const c = t.c, k = c.kutu.getBoundingClientRect(), icerde = e.type === 'pointerup' && e.clientY > k.top - 36 && e.clientY < k.bottom + 36;
  if (t.suruyor) t.sira = camYakin(c, camParmak(c, e));
  tutus = null; camUzerinde(c, null);
  const simdi = camSecili(c), i = icerde ? t.sira : simdi, oge = c.ogeler[i];   // dışarıda kalktıysa vazgeçilmiş sayılır
  c.n = i; c.bekliyor = i !== simdi; camGit(c, camDinlenme(c, i));
  if (i !== simdi) { yutmaBitis = 0; oge.click(); }   // art arda hızlı dokunuşta öncekinin yutması bunu durdurmasın
  // Seçimi burada yaptık; ardından gelen dokunma bir daha yapmasın. Klavye ve ekran okuyucu düğmenin kendisini kullanır.
  yutmaBitis = performance.now() + 80;
  if (cizimBekliyor) ciz();
  lastikBirak(c);
}
for (const o of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(o, camBirak);
document.addEventListener('dragstart', e => { if (e.target.closest?.('[data-cam]')) e.preventDefault(); });

const altMenu = $('#alt'), sekmeler = [...document.querySelectorAll('#alt a')];
function sekmeSec() {
  const i = sekmeler.findIndex(a => a.hash === '#' + sayfa());
  sekmeler.forEach((a, n) => n === i ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  camlariBagla();
}
addEventListener('keydown', e => { if (e.key === 'Tab') document.documentElement.toggleAttribute('data-klavye', true); });
addEventListener('pointerdown', () => document.documentElement.toggleAttribute('data-klavye', false));
document.addEventListener('touchstart', () => {}, { passive: true });   // iPhone basılı görünümü (:active) ancak böyle gösterir
// Ayar düğmeleri parmakla da sürüklenir; bırakıldığı yarıya göre açılır ya da kapanır
let anahtar = null;
document.addEventListener('pointerdown', e => {
  const d = e.isPrimary && !e.button && e.target.closest?.('.secim input');
  if (d && !d.disabled) anahtar = { d, id: e.pointerId, x: e.clientX, bas: +d.checked, oran: +d.checked, suruyor: false };
});
document.addEventListener('pointermove', e => {
  const a = anahtar;
  if (!a || e.pointerId !== a.id) return;
  if (!a.suruyor) {
    if (Math.abs(e.clientX - a.x) < 5) return;
    a.suruyor = true; a.d.setPointerCapture(a.id); a.d.classList.add('surukle');
  }
  const oran = Math.max(0, Math.min(1, a.bas + (e.clientX - a.x) / 24));
  if (oran !== a.oran) a.d.classList.toggle('sola', oran < a.oran);
  a.oran = oran; a.d.style.setProperty('--konum', oran);
});
for (const o of ['pointerup', 'pointercancel']) document.addEventListener(o, e => {
  const a = anahtar;
  if (!a || e.pointerId !== a.id) return;
  anahtar = null;
  if (!a.suruyor) return;
  a.d.classList.remove('surukle', 'sola'); a.d.style.removeProperty('--konum');
  const yut = c => { if (c.target.closest?.('.secim')) { c.preventDefault(); c.stopPropagation(); } };   // ardından gelen dokunma geri çevirmesin
  addEventListener('click', yut, { capture: true, once: true }); setTimeout(() => removeEventListener('click', yut, true), 60);
  if (o === 'pointerup' && a.oran > .5 !== a.d.checked) { a.d.checked = !a.d.checked; a.d.dispatchEvent(new Event('change', { bubbles: true })); }
});

// Aşağı kaydırınca alt menü küçülür ve yazıları gizlenir, yukarı kaydırınca geri gelir. Üst kenardaki bulanıklık da kaydırınca belirir.
let kaydirmaDonus = 0;
function kaydirildi() {
  const y = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));   // iPhone'daki lastik gibi esneme sayılmaz
  document.documentElement.toggleAttribute('data-kaydi', y > 8);
  if (tutus) return;
  const kucuk = altMenu.classList.contains('ince');
  // Son yön değişiminden bu yana gidilen yola bakılır, küçük titremeler menüyü oynatmaz
  if (kucuk ? y > kaydirmaDonus : y < kaydirmaDonus) kaydirmaDonus = y;
  if (y < 40 || azHareket() || kucuk && kaydirmaDonus - y > 16) { altMenu.classList.remove('ince'); kaydirmaDonus = y; }
  else if (!kucuk && y > 80 && y - kaydirmaDonus > 28) { altMenu.classList.add('ince'); kaydirmaDonus = y; }
}
addEventListener('scroll', kaydirildi, { passive: true });
altMenu.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) altMenu.classList.remove('ince'); });

function ciz() {
  if (!D) return;
  if (tutus) { cizimBekliyor = true; return; }   // parmak camın üstündeyken sayfa yenilenmesin
  cizimBekliyor = false;
  const s = sayfa();
  $('#alt').hidden = false; gorunumUygula();
  kimlikUygula(kulupler.every(k => k.tip === 'kitap') ? 'kitap' : 'film', D.kulup.ad);
  const adlar = ADLAR();
  for (const a of document.querySelectorAll('#alt a')) a.lastElementChild.textContent = adlar[a.hash.slice(1)];
  $('#alt a use').setAttribute('href', sz('#i-bilet', '#i-kitap'));
  sekmeSec();
  // Yazarken arama kutusu yeniden çizilmesin
  if (s === 'oner' && s === sonSayfa && document.activeElement?.id === 'ara') { $('#sonuclar').innerHTML = sonucCiz(); return; }
  const odak = document.activeElement?.dataset;
  const anahtar = icerik.contains(document.activeElement) && odak?.id ? `[data-is="${odak.is}"][data-id="${odak.id}"]` : '';
  icerik.innerHTML = SAYFALAR[s]();
  if (s !== sonSayfa) { scrollTo(0, 0); sonSayfa = s; }
  else if (anahtar) icerik.querySelector(anahtar)?.focus({ preventScroll: true });
  document.title = D.kulup.ad;
  if (!pencere.open) sohbetleriKur();
  okunmamisCiz(); gecisIsaretle(); camlariBagla(); fotolariGetir(); kapaklariBul(); kazananAcilisi();
  if (!azHareket()) setTimeout(() => camlar.forEach(mercekHazirla), 300);
}

const ISLER = {
  kapat: () => pencereKapat(),
  profil: () => profilAc(),
  bolum: d => bolumSec(d.closest('.bolum').dataset.bolum),
  tema: () => gorunumDegistir({ tema: koyuMu(gorunum()) ? 'light' : 'dark' }),
  zemin: d => { gorunumDegistir({ zemin: d.dataset.z }); if (d.dataset.z === 'afis' && !D.haftanin) bildir(`${secilenAdi()} seçilince zemin onun ${sz('afişi', 'kapağı')} olacak.`); },
  sayac(d) { const o = d.parentElement.querySelector('output'); const y = Math.min(20, Math.max(1, +o.value + +d.dataset.n)); if (y !== +o.value) { o.value = y; kipir(o); } },
  acilir: d => { const b = d.closest('.bolum'); d.setAttribute('aria-expanded', b.classList.toggle('acik')); },
  detay: d => afisten(d, () => detayAc(d.dataset.id)),
  puan: d => puanAc(d.dataset.id),
  sirala: d => { siralama = d.dataset.k; ciz(); },
  'oner-ac': d => afisten(d, () => onerAc(d.dataset.id)),
  'kitap-ac': d => afisten(d, () => kitapOnerAc(arama.sonuc[+d.dataset.n])),
  'kitap-elle': () => kitapOnerAc(),
  'ara-sil': () => { const a = $('#ara'); a.value = ''; a.focus(); a.dispatchEvent(new Event('input', { bubbles: true })); },
  'tarih-sec': () => { profilAc('yonetim'); $('#aTarih').scrollIntoView({ block: 'center' }); $('#aTarih').focus({ preventScroll: true }); },
  'kitap-genis': () => { scrollTo({ top: 0, behavior: azHareket() ? 'auto' : 'smooth' }); genisAra(); },   // bulunanlar en üste eklenir
  kulup: d => kulupSec(+d.dataset.id),
  'katil-ac': () => katilAc(),
  'kitap-kur': d => onayla(d, d.dataset.onay, () => dugmeyle(d, async () => {
    await kulubeGir(await cagir('fk_kitap_kur', { p_token: token }), ''); bildir('Kitap kulübü açıldı. Davet linki profilinde.');
  })),
  koltuk(d) {
    const n = +d.dataset.n, f = d.closest('form'); kipir(d);
    f.dataset.puan = n;
    for (const k of f.querySelectorAll('.koltuk')) { k.classList.toggle('dolu', +k.dataset.n <= n); k.setAttribute('aria-pressed', +k.dataset.n === n); }
    f.querySelector('.d').disabled = false;
  },
  oy: d => dugmeyle(d, async () => {
    const a = D.adaylar.find(x => x.id === d.dataset.id);
    if (!a) return;
    const ver = !a.oyum;
    await islem('fk_oy', { p_oneri: a.id, p_ver: ver });
    const bekle = pencere.open ? 260 : 0;
    if (bekle) pencereKapat();
    setTimeout(() => oyDalgasi(a.id, ver), azHareket() ? 0 : bekle);
  }),
  'geri-cek': d => onayla(d, 'Geri çekmek için yeniden dokun', () => dugmeyle(d, async () => {
    await islem('fk_geri_cek', { p_oneri: d.dataset.id }); pencereKapat(); bildir(sz('Film adaylardan çıktı.', 'Kitap adaylardan çıktı.'));
  })),
  yonet: d => onayla(d, d.dataset.onay, () => dugmeyle(d, async () => {
    const i = d.dataset.islem;
    await islem('fk_yonet', { p_islem: i, p_veri: d.dataset.uye ? { uye: d.dataset.uye } : {} });
    if (i === 'simdi_kapat') { pencere.close(); location.hash = '#hafta'; bildir(`${secilenAdi()} belli oldu.`); return; }
    const y = pencere.scrollTop; profilAc(); pencere.scrollTop = y;
    bildir({ yonetici_yap: 'Yönetici yapıldı.', yonetici_al: 'Yöneticiliği kaldırıldı.', pin_sifirla: 'PIN sıfırlandı. İlk girişte yazacağı PIN yenisi olacak.', uye_cikar: 'Üye çıkarıldı.', davet_yenile: 'Davet kodu yenilendi.' }[i]);
  })),
  'liste-sec'(d) {
    const s = pencere.querySelector('#' + d.dataset.id);
    menuKapat(true);
    if (!s || s.selectedIndex === +d.dataset.n) return;
    s.selectedIndex = +d.dataset.n; pencere.querySelector(`[data-secici="${s.id}"] .secici span`).textContent = s.selectedOptions[0].text;
    for (const o of ['input', 'change']) s.dispatchEvent(new Event(o, { bubbles: true }));
  },
  menu(d, e) { if (menu?.anahtar === menuAnahtari(d)) menuKapat(); else menuAc(d, e.detail === 0); },
  yanitla(d) {
    const m = sohbet(d.dataset.film).mesajlar.find(x => x.id === +d.dataset.id);
    menuKapat();
    if (m) yanitSec(d.dataset.film, { id: m.id, ad: m.ben ? 'Sen' : m.ad, metin: m.metin });
  },
  async 'mesaj-kopya'(d) {
    const m = sohbet(d.dataset.film).mesajlar.find(x => x.id === +d.dataset.id);
    menuKapat();
    try { await navigator.clipboard.writeText(m.metin); bildir('Mesaj kopyalandı.'); } catch { bildir('Mesaj kopyalanamadı.'); }
  },
  'yanit-iptal': d => yanitSec(d.dataset.film, null),
  'mesaja-git'(d) {
    const h = d.closest('.mesajlar').querySelector(`[data-m="${d.dataset.id}"]`);
    if (!h) return bildir('Bu mesaj artık listede yok.');
    h.scrollIntoView({ block: 'center', behavior: azHareket() ? 'auto' : 'smooth' });
    h.classList.remove('vurgu'); void h.offsetWidth; h.classList.add('vurgu');
  },
  'mesaj-sil': d => onayla(d, d.dataset.onay, () => dugmeyle(d, async () => mesajAl(d.dataset.film, await cagir('fk_mesaj_sil', { p_token: token, p_mesaj: +d.dataset.id })))),
  'bildirim-ac': d => dugmeyle(d, async () => { if (!await bildirimAc()) return ciz(); ciz(); if (pencere.open) profilAc(); bildir('Bildirimler açıldı.'); }),
  'izin-yardim': izinYardimi,
  'bildirim-kapat': d => dugmeyle(d, async () => { await bildirimKapat(); yazar.yaz(ozel('fk_bildirim_sonra'), '1'); ciz(); profilAc(); bildir('Bu telefona bildirim gelmeyecek.'); }),
  'bildirim-sonra': () => { yazar.yaz(ozel('fk_bildirim_sonra'), '1'); ciz(); bildir('Profilinden istediğin zaman açabilirsin.'); },
  async davet() {
    const url = davetLinki(), text = `${D.kulup.ad} seni bekliyor. ${sz('Film', 'Kitap')} öner, oyla, puanla:`;
    if (navigator.share) { try { await navigator.share({ title: D.kulup.ad, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text} ${url}`); bildir('Davet linki kopyalandı.'); } catch { bildir(url); }
  },
  cikis: d => onayla(d, d.dataset.onay, async () => {
    const t = token;
    try { await bildirimKapat(); } catch { /* kayıt oturumla birlikte geçersiz kalır */ }
    yazar.yaz(ozel('fk_bildirim_kapali'), null);
    oturumuKapat();
    try { await cagir('fk_cikis', { p_token: t }); } catch { /* telefon zaten çıkmış durumda */ }
  })
};

// Geri alınamayan işler ikinci dokunuş ister.
function onayla(d, soru, is) {
  if (d.dataset.emin) return is();
  const y = d.querySelector('span') || d, eski = y.innerHTML;
  d.dataset.emin = '1'; y.textContent = soru;
  setTimeout(() => { if (d.isConnected && !d.disabled) { delete d.dataset.emin; y.innerHTML = eski; } }, 4000);
}

// Kapalı bölümdeki eksik alan gönderimi sessizce durdururdu: bölüm açılır, alan gösterilir
document.addEventListener('invalid', e => {
  const b = e.target.closest?.('.bolum:not(.acik)');
  if (!b) return;
  e.preventDefault(); b.classList.add('acik'); b.querySelector('h3 button').setAttribute('aria-expanded', 'true');
  setTimeout(() => { if (e.target.isConnected && !e.target.checkValidity()) e.target.reportValidity(); }, azHareket() ? 30 : 380);
}, true);

const FORMLAR = {
  async mesaj(f) {
    const id = f.dataset.id, s = sohbet(id), g = f.querySelector('.mesaj'), metin = g.value.trim();
    if (!metin) return;
    const y = await cagir('fk_mesaj_yaz', { p_token: token, p_oneri: id, p_metin: metin, p_spoiler: s.spoiler, p_yanit: s.yanit?.id ?? null });
    yanitSec(id, null);
    // İstek sürerken yazılmaya başlanan yeni mesaj silinmesin
    if (g.value.trim() === metin) { g.value = ''; s.taslak = ''; g.closest('.arama').classList.remove('dolu'); kalanYaz(g, f.querySelector('.kalan')); }
    s.spoiler = false; f.querySelector('[data-spoiler]').checked = false;
    mesajAl(id, y, true);
  },
  async giris(f) {
    const al = a => f.querySelector(a).value, kod = al('#gKod').trim().toUpperCase(), h = f.querySelector('.hata'), ek = kulupler.length > 0;
    h.hidden = true;
    const y = await cagir('fk_katil', { p_davet: kod, p_ad: al('#gAd'), p_pin: al('#gPin') });
    if (y.hata) { h.textContent = y.hata; h.hidden = false; return; }
    yazar.yaz('fk_davet', kod);
    await kulubeGir(y, kod);
    if (ek) bildir(`${D.kulup.ad} eklendi. Üstteki düğmeyle geçiş yapabilirsin.`);
  },
  async oner() {
    if (kitapMi()) {
      const k = onerilecek, ad = $('#kAd').value.trim(), yazar_ = $('#kYazar').value.trim();
      if (!ad || !yazar_) throw new Error('Kitabın adını ve yazarını yaz.');
      const { id, g, ...bilgi } = k;
      await islem('fk_oner', { p_film: { ...bilgi, ad, yazar: yazar_, imdb: id || await KITAP.kimlik(ad, yazar_) }, p_aciklama: $('#neden').value });
    } else await islem('fk_oner', { p_film: { ...onerilecek, trAd: $('#trAd').value }, p_aciklama: $('#neden').value });
    pencere.close(); arama = { q: '', sonuc: null, hata: '' };
    location.hash = '#adaylar'; bildir('Önerin adaylara eklendi.');
  },
  async puan(f) {
    await islem('fk_puanla', { p_oneri: f.dataset.id, p_puan: +f.dataset.puan, p_yorum: $('#yorum').value });
    if (kayitBul(f.dataset.id) === D.haftanin) pencereKapat(); else detayAc(f.dataset.id);
    bildir('Puanın kaydedildi.');
  },
  async ayar() {
    const v = { ad: $('#aAd').value, ...($('#aDonem').value !== D.kulup.donem && { donem: $('#aDonem').value }), oySiniri: +$('#aOy').value, oneriSiniri: +$('#aOneri').value };
    const gun = +$('#aGun').value, saat = +$('#aSaat').value;
    if ($('#aDonem').value === 'elle') Object.assign(v, { saat, tarih: $('#aTarih').value });
    else if (gun !== D.kulup.gun || saat !== D.kulup.saat) Object.assign(v, { gun, saat });
    await islem('fk_yonet', { p_islem: 'ayar', p_veri: v });
    const yer = pencere.scrollTop; profilAc(); pencere.scrollTop = yer; bildir('Ayarlar kaydedildi.');
  }
};

document.addEventListener('click', e => {
  if (e.target === pencere) return pencereKapat();
  const d = e.target.closest('[data-is]');
  if (d) ISLER[d.dataset.is]?.(d, e);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target; dugmeyle(f.querySelector('.d:not([type=button]), .gonder'), () => FORMLAR[f.dataset.form](f));
});
document.addEventListener('input', e => {
  if (e.target.id === 'aDonem') for (const x of pencere.querySelectorAll('[data-elle]')) x.hidden = (x.dataset.elle === '1') !== (e.target.value === 'elle');
  if (e.target.id === 'ara') ara(e.target.value);
  if (e.target.matches('textarea')) alaniUydur(e.target);
  e.target.closest('.arama')?.classList.toggle('dolu', !!e.target.value.trim());   // temizle ya da gönder düğmesi yazınca ayrılır
  if (e.target.dataset.mesaj) { sohbet(e.target.dataset.mesaj).taslak = e.target.value; kalanYaz(e.target, e.target.form.querySelector('.kalan')); }
});
// Gönder'e dokununca klavye açık kalsın
let yaziyordu = null;
document.addEventListener('pointerdown', e => { yaziyordu = document.activeElement?.matches('.mesaj') ? document.activeElement : null; if (e.target.closest('.gonder, .spoiler-d, .yanit-iptal, .arama-sil')) e.preventDefault(); });
document.addEventListener('mousedown', e => { if (e.target.closest('.gonder, .spoiler-d, .yanit-iptal, .arama-sil')) e.preventDefault(); });
document.addEventListener('focusout', () => setTimeout(() => { if (cizimBekliyor && !document.activeElement?.dataset.mesaj) ciz(); }, 400));
pencere.addEventListener('cancel', e => { if (menu && e.cancelable) { e.preventDefault(); return menuKapat(true); } if (e.cancelable && !azHareket()) { e.preventDefault(); pencereKapat(); } });   // Esc ve geri hareketi
pencere.addEventListener('close', () => { ucusuBitir(); donusAfisi = null; if (D) sohbetleriKur(); });
document.addEventListener('change', async e => {
  if (e.target.id === 'kFoto') {
    const d = e.target.files[0], k = onerilecek;
    if (!d) return;
    try { k.kapakVeri = await KITAP.kucult(d); } catch { return bildir('Bu fotoğraf okunamadı. Başka bir fotoğraf dene.'); }
    const yeni = afis('k', { ad: $('#kAd').value, kapakVeri: k.kapakVeri }, 'medium'), eski = pencere.querySelector('.kunyeli .afis');
    if (eski) eski.outerHTML = yeni; else $('#kOnizleme').innerHTML = `<div class="kunyeli">${yeni}<p class="soluk">Kapak hazır.</p></div>`;
    e.target.parentElement.querySelector('span').textContent = 'Kapağı değiştir';
    return;
  }
  if (e.target.matches('.secim input')) e.target.classList.add('oynadi');
  if (e.target.dataset.spoiler) { sohbet(e.target.dataset.spoiler).spoiler = e.target.checked; yaziyordu?.focus({ preventScroll: true }); return; }   // klavye kapanmasın
  // Telefonun ayarıyla aynıysa seçim saklanmaz, sonradan telefondaki değişikliği izlemeyi sürdürür
  if (e.target.id === 'hareket') return gorunumDegistir({ hareket: e.target.checked === !telefonAz.matches ? undefined : e.target.checked ? 'acik' : 'kapali' });
  const k = e.target.dataset.tercih;
  if (!k) return;
  const kutu = e.target;
  try { durumAl(await cagir('fk_tercih', { p_token: token, p_tur: k, p_acik: kutu.checked })); ozetYaz('bildirim', bildirimOzeti()); }
  catch (h) { kutu.checked = !kutu.checked; bildir(h.message); }
});
// Bildirime dokununca açık uygulama ilgili bölüme geçer
navigator.serviceWorker?.addEventListener('message', e => {
  if (!SAYFALAR[e.data?.sayfa]) return;
  if (e.data.kulup && e.data.kulup !== aktif) kulupSec(e.data.kulup);
  if (pencere.open) pencere.close();
  if (sayfa() !== e.data.sayfa) location.hash = '#' + e.data.sayfa;
  yenile().catch(() => {});
});
document.addEventListener('error', e => {
  const r = e.target;
  if (r.tagName !== 'IMG') return;
  const y = r.dataset.yedek; delete r.dataset.yedek;
  if (y) r.src = y; else r.remove();
}, true);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', gorunumUygula);
telefonAz.addEventListener('change', gorunumUygula);
if ('Notification' in window) {
  navigator.permissions?.query({ name: 'notifications' }).then(p => { p.onchange = izinSonradanVerildi; }).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) izinSonradanVerildi(); });   // ayarlardan dönünce
}
addEventListener('hashchange', () => {
  if (pencere.open) pencere.close();
  if (!token) return girisCiz();
  if (!D) return;
  if (linkKodu()) return davetiIsle(linkKodu());
  if (document.hidden) return ciz();
  sekmeSec(); requestAnimationFrame(() => setTimeout(ciz));   // önce cam harekete geçsin, sayfa hemen ardından çizilir
});

// Yeni sürüm yayınlandıysa sayfayı yeniler; yarım kalmış yazı varsa bekler.
async function surumDenetle() {
  if (document.hidden || pencere.open || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || [...sohbetler.values()].some(s => s.taslak)) return;
  try {
    const { surum } = await (await fetch('surum.json', { cache: 'no-store' })).json();
    if (!surum || surum === SURUM || sessionStorage.getItem('fk_surum') === surum) return;
    sessionStorage.setItem('fk_surum', surum);   // aynı sürüm için tek deneme, döngüye girmesin
    location.reload();
  } catch { /* bağlantı yoksa sonra yeniden bakılır */ }
}
document.addEventListener('visibilitychange', surumDenetle);
setInterval(surumDenetle, 300000);

const sessizYenile = () => { if (!document.hidden) yenile().then(digerleriYenile).catch(() => {}); };
document.addEventListener('visibilitychange', sessizYenile);
setInterval(sessizYenile, 60000);
setInterval(sohbetYenile, 6000);
setInterval(gorunumUygula, 600000);  // Günün saati zemini gökyüzünü izler
setInterval(() => { if (D) for (const k of document.querySelectorAll('[data-kalan]')) k.textContent = kalanYazi(); }, 20000);

if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

async function basla() {
  gorunumUygula(); surumDenetle();
  if (!window.AYAR?.supabaseAdresi || !AYAR.supabaseAnahtari) {
    icerik.innerHTML = '<p class="bekle">Kurulum tamamlanmadı: ayar.js dosyasına Supabase adresini ve anahtarını yazın.</p>'; return;
  }
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  if (!token) return girisCiz();
  const kod = linkKodu();
  await baslaKulup();
  if (D) davetiIsle(kod);
}
async function baslaKulup() {
  const t = token;
  try { await yenile(); digerleriYenile(); }
  catch (e) {
    if (t !== token || D) return;
    icerik.innerHTML = `<div class="sayfa" style="padding-top:30vh"><section class="kart"><p>${esc(e.message)}</p><div class="dugmeler"><button class="d" id="tekrar">Yeniden dene</button></div></section></div>`;
    $('#tekrar').onclick = baslaKulup;
  }
}
basla();
}
