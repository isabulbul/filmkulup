'use strict';
{
const SURUM = '20261225065119';   // surum.sh yazar, elle değiştirmeyin
const CINEMETA = 'https://v3-cinemeta.strem.io';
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

let token = yazar.oku('fk_token');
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
  if (j?.message === 'OTURUM_YOK') { oturumuKapat(); throw new Error('Oturumun kapanmış, yeniden giriş yap.'); }
  // P0001: veritabanındaki kuralların kendi Türkçe iletileri
  throw new Error(j?.code === 'P0001' ? j.message : 'Sunucu yanıt vermedi. Biraz sonra yeniden dene.');
}

function durumAl(yeni) {
  saatFarki = new Date(yeni.simdi) - Date.now();
  const once = D && JSON.stringify({ ...D, simdi: 0 });
  D = yeni;
  return once !== JSON.stringify({ ...D, simdi: 0 });
}

const islem = async (ad, veri) => { durumAl(await cagir(ad, { p_token: token, ...veri })); ciz(); };

let cizimBekliyor = false;
async function yenile() {
  if (!token) return;
  const degisti = durumAl(await cagir('fk_durum', { p_token: token }));
  bildirimEsle();
  if (!degisti) return;
  okunmamisCiz();   // mesaj yazılırken sayfa yeniden çizilmese de işaretler güncellensin
  if (document.activeElement?.dataset.mesaj) cizimBekliyor = true;   // mesaj yazılırken klavye kapanmasın
  else ciz();
}

function oturumuKapat() {
  token = null; D = null; sohbetler.clear(); abonelik = null; eslendi = kayitOkundu = false; yazar.yaz('fk_token', null);
  if (pencere.open) pencere.close();
  girisCiz();
}

let bildirimSuresi;
function bildir(t) {
  const b = $('#bildirim');
  // Açık <dialog> sayfanın üstünde kalır; ileti içine taşınır. Popover olması, pencere kaydırılmışken de ekranın altında durmasını sağlar.
  b.classList.remove('acik');
  (pencere.open ? pencere : document.body).append(b);
  b.textContent = t;
  if (b.showPopover) { b.popover = 'manual'; if (b.matches(':popover-open')) b.hidePopover(); b.showPopover(); b.offsetWidth; }
  b.classList.add('acik');
  clearTimeout(bildirimSuresi);
  bildirimSuresi = setTimeout(() => b.classList.remove('acik'), 3800);
}

async function dugmeyle(dugme, is) {
  if (dugme) dugme.disabled = true;
  try { await is(); } catch (e) { bildir(e.message); } finally { if (dugme) dugme.disabled = false; }
}

// ---------- Ortak parçalar ----------

const filmAdi = f => f.trAd || f.ad;
const afis = (imdb, ad, boy = 'small') =>
  `<span class="afis"><span>${esc(ad)}</span><img src="https://images.metahub.space/poster/${boy}/${esc(imdb)}/img" alt="" loading="lazy" decoding="async"></span>`;
const imdbLink = (imdb, f) => `<a class="imdb" href="https://www.imdb.com/title/${esc(imdb)}/" target="_blank" rel="noopener noreferrer" aria-label="${esc(filmAdi(f))} IMDb sayfası${f.imdbPuan ? `, puanı ${esc(f.imdbPuan.replace('.', ','))}` : ''}">IMDb${f.imdbPuan ? ` <b>${esc(f.imdbPuan.replace('.', ','))}</b>` : ''}</a>`;
const kunye = f => [f.yil, f.sure, f.tur].filter(Boolean).map(esc).join(', ');
const basHarf = ad => [...ad.trim().split(/\s+/)].slice(0, 2).map(x => [...x][0]).join('').toLocaleUpperCase('tr');
const ik = ad => `<svg class="ik" aria-hidden="true"><use href="#i-${ad}"/></svg>`;
const kisi = (ad, dolu) => `<span class="kisi ${dolu ? 'dolu' : ''}" aria-hidden="true">${esc(basHarf(ad))}</span>`;
const baslik = (simge, ad, alt) => `<header class="kart bas"><span class="yuvarlak">${ik(simge)}</span><div><h1>${esc(ad)}</h1><p>${alt}</p></div>
  <button class="yuvarlak" type="button" data-is="profil" aria-label="Profil, davet ve görünüm">${esc(basHarf(D.ben.ad))}</button></header>`;
const sayi = n => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
// Saate gelen bulunma eki: 21.00'de, 19.00'da, 23.00'te
const SAAT_EKI = 'da de de te te te da de de da da de de te te te da de de da de de de te'.split(' ');
const saatYaz = s => String(s).padStart(2, '0') + '.00';
const kapanisYazi = () => {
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
  const bas = baslik('bilet', D.kulup.ad, h ? 'Haftanın filmi' : 'İlk film henüz seçilmedi');
  const siradaki = `<section class="kart siradaki"><div><h2>Sıradaki film</h2><p class="soluk kucuk-yazi" style="margin-top:4px">${kapanisYazi().replace(/^./, c => c.toLocaleUpperCase('tr'))} belli oluyor</p>
      <p class="buyuk" data-kalan>${kalanYazi()}</p></div>
    ${n ? `<div class="mini" aria-hidden="true">${D.adaylar.slice(0, 3).map(a => afis(a.imdb, filmAdi(a.film))).join('')}</div>` : '<span></span>'}
    <a class="d ikinci" href="${n ? '#adaylar' : '#oner'}">${n ? `${n} adayı gör, oy ver` : 'Film öner'}</a></section>`;
  if (!h) {
    return `<div class="sayfa">${bas}${bildirimDavetKarti()}<section class="kart"><h2 style="font-size:24px">${n ? 'Kulübün ilk filmi seçiliyor' : 'İlk filmi sen öner'}</h2>
      <p class="soluk">${n ? 'En çok oyu alan aday, haftanın filmi olacak.' : 'Bir film öner, arkadaşların da önersin. Sonra birlikte oylayın.'}</p>
      ${n ? '' : `<div class="dugmeler"><a class="d" href="#oner">${ik('ara')}Film öner</a></div>`}</section>${n ? siradaki : ''}</div>`;
  }
  const f = h.film, izledi = new Set(h.izleyen);
  const kisiler = [...h.izleyen, ...D.uyeler.map(u => u.ad).filter(a => !izledi.has(a))];
  return `<div class="sayfa">${bas}${bildirimDavetKarti()}<section class="kart">
      <div class="film-ust">${afis(h.imdb, filmAdi(f), 'medium')}
        <div><h2>${esc(filmAdi(f))}</h2>
          ${f.trAd ? `<p class="asil">${esc(f.ad)}</p>` : ''}
          <p>${kunye(f)}</p>${f.yonetmen ? `<p>${esc(f.yonetmen)}</p>` : ''}
          <div class="film-alt">${imdbLink(h.imdb, f)}<button class="metin" data-is="detay" data-id="${h.id}">${ik('bilgi')}Ayrıntılar</button></div></div></div>
      <div class="oyuk alinti">${kisi(h.oneren)}<div><b>${esc(h.oneren)} önerdi</b>${h.aciklama ? `<p>${esc(h.aciklama)}</p>` : ''}</div></div>
      <div class="izleme"><span>${izledi.size ? `${kisiler.length} kişiden ${izledi.size} kişi izledi` : 'Henüz kimse izlemedi'}</span></div>
      <ul class="kisiler">${kisiler.map(a => `<li title="${esc(a)}" aria-label="${esc(a)}${izledi.has(a) ? ' izledi' : ' henüz izlemedi'}">${kisi(a, izledi.has(a))}</li>`).join('')}</ul>
      <div class="dugmeler"><button class="d ${h.benim ? 'ikinci' : ''}" data-is="puan" data-id="${h.id}">${h.benim ? `Puanın ${h.benim.puan}, değiştir` : `${ik('tamam')}İzledim, puan ver`}</button></div>
      ${h.benim ? '' : '<p class="alt-not">Puanlar ve yorumlar, sen puan verince açılır.</p>'}
    </section>
    ${sohbetKutusu(h.id, 'kart')}
    ${h.puanlar ? `<section class="kart">${puanListesi(h)}</section>` : ''}${siradaki}</div>`;
}

function adaylarCiz() {
  const hak = D.kulup.oySiniri, kalan = hak - D.adaylar.filter(a => a.oyum).length;
  return `<div class="sayfa">${baslik('oy', 'Adaylar', `Oylama ${kapanisYazi()} bitiyor`)}
    ${D.adaylar.length ? `<div class="kart hak"><span><b>${kalan > 0 ? `${kalan} oy hakkın kaldı` : 'Oylarını kullandın'}</b></span><div aria-hidden="true">${Array.from({ length: hak }, (_, i) => `<i class="${i < kalan ? 'var' : ''}"></i>`).join('')}</div></div>
    <ul class="kart liste">${D.adaylar.map(a => `<li>
      <button class="ac" data-is="detay" data-id="${a.id}" aria-label="${esc(filmAdi(a.film))} ayrıntıları">${afis(a.imdb, filmAdi(a.film))}</button>
      <div><button class="ac" data-is="detay" data-id="${a.id}"><h2>${esc(filmAdi(a.film))}</h2>
        <p class="soluk">${[a.film.yil, a.film.yonetmen].filter(Boolean).map(esc).join(', ')}</p>
        <p class="not">${a.aciklama ? `${esc(a.oneren)}: ${esc(a.aciklama)}` : `${esc(a.oneren)} önerdi`}</p>
        ${a.kalan === 1 ? '<p><span class="etiket">Son haftası</span></p>' : ''}</button>${imdbLink(a.imdb, a.film)}</div>
      <button class="oy" data-is="oy" data-id="${a.id}" aria-pressed="${a.oyum}" aria-label="${esc(filmAdi(a.film))}: ${a.oy} oy. ${a.oyum ? 'Oyunu geri al' : 'Oy ver'}"><b>${a.oy}</b>${a.oyum ? 'Oyladın' : 'Oy ver'}</button></li>`).join('')}</ul>`
    : `<section class="kart"><h2>Henüz aday yok</h2><p class="soluk">İlk öneriyi sen yap, arkadaşların oylasın.</p><div class="dugmeler"><a class="d" href="#oner">${ik('ara')}Film öner</a></div></section>`}</div>`;
}

function izlenenlerCiz() {
  const l = [...D.izlenenler];
  if (siralama === 'puan') l.sort((a, b) => (b.ortalama ?? -1) - (a.ortalama ?? -1));
  if (siralama === 'bekleyen') l.sort((a, b) => !!a.benim - !!b.benim);
  return `<div class="sayfa">${baslik('yildiz', 'İzlenenler', l.length ? `${l.length} film` : 'Kulübün arşivi')}
    ${l.length ? `<div class="seg" role="group" aria-label="Sıralama">${[['yeni', 'En yeni'], ['puan', 'En sevilen'], ['bekleyen', 'Puanlamadığım']]
      .map(([k, a]) => `<button data-is="sirala" data-k="${k}" aria-pressed="${siralama === k}">${a}</button>`).join('')}</div>
    <ul class="kart liste">${l.map(f => `<li>
      <button class="ac" data-is="detay" data-id="${f.id}" aria-label="${esc(filmAdi(f.film))} ayrıntıları">${afis(f.imdb, filmAdi(f.film))}</button>
      <button class="ac" data-is="detay" data-id="${f.id}"><h2>${esc(filmAdi(f.film))}</h2>
        <p class="soluk">${[f.film.yil, f.film.yonetmen].filter(Boolean).map(esc).join(', ')}</p>
        <p>${f.izleyen.length} kişi puanladı${f.benim ? `, sen ${f.benim.puan}` : ''}</p></button>
      ${f.ortalama != null ? `<span class="orta" aria-label="Ortalama ${sayi(f.ortalama)}">${sayi(f.ortalama)}</span>` : f.benim ? '<span></span>' : `<button class="d kucuk" data-is="puan" data-id="${f.id}">Puanla</button>`}</li>`).join('')}</ul>`
    : '<section class="kart"><p class="soluk">Haftanın filmi değiştikçe eskileri ortalama puanlarıyla burada birikir. Geç izlediğin filmi de buradan puanlayabilirsin.</p></section>'}</div>`;
}

function onerCiz() {
  const kalan = D.kulup.oneriSiniri - D.adaylar.filter(a => a.benimOnerim).length;
  return `<div class="sayfa">${baslik('ara', 'Film öner', kalan > 0 ? `${kalan} öneri hakkın var` : 'Hakkın dolu, önce bir önerini geri çek')}
    <div class="kart arama hak">${ik('ara')}
      <input id="ara" type="search" enterkeyhint="search" autocomplete="off" placeholder="Film adı, Türkçe de olur" aria-label="Film adı" value="${esc(arama.q)}"></div>
    <div id="sonuclar" aria-live="polite">${sonucCiz()}</div></div>`;
}

function sonucCiz() {
  const not = t => `<section class="kart"><p class="soluk">${t}</p></section>`;
  if (arama.hata) return not(esc(arama.hata));
  if (!arama.sonuc) return arama.q.trim().length > 1 ? not('Aranıyor') : not('Önermek istediğin filmi ara, afişine dokun ve nedenini bir cümleyle yaz.');
  if (!arama.sonuc.length) return not('Bu adla film bulunamadı. Özgün adını ya da daha kısa bir bölümünü dene.');
  const aday = new Set(D.adaylar.map(a => a.imdb));
  const secilen = new Set([D.haftanin, ...D.izlenenler].filter(Boolean).map(a => a.imdb));
  return `<section class="kart izgara">${arama.sonuc.map(m => `<button data-is="oner-ac" data-id="${esc(m.id)}">${afis(m.id, m.name)}<b>${esc(m.name)}</b><span class="soluk">${esc(m.releaseInfo)}</span>${
    aday.has(m.id) ? '<br><span class="etiket">Aday</span>' : secilen.has(m.id) ? '<br><span class="etiket">Seçildi</span>' : ''}</button>`).join('')}</section>`;
}

let aramaSuresi, aramaIptal;
function ara(q) {
  arama = { q, sonuc: null, hata: '' };
  clearTimeout(aramaSuresi); aramaIptal?.abort();
  const t = q.trim();
  const goster = () => { const s = $('#sonuclar'); if (s) s.innerHTML = sonucCiz(); };
  goster();
  if (t.length < 2) return;
  aramaSuresi = setTimeout(async () => {
    const c = aramaIptal = new AbortController();
    try {
      const y = await fetch(`${CINEMETA}/catalog/movie/top/search=${encodeURIComponent(t)}.json`, { signal: c.signal });
      if (!y.ok) throw 0;
      arama.sonuc = ((await y.json()).metas || []).filter(m => /^tt\d{5,10}$/.test(m.id)).slice(0, 30);
    } catch { if (c.signal.aborted) return; arama.hata = 'Film arama servisine ulaşılamadı. Biraz sonra yeniden dene.'; }
    if (!c.signal.aborted) goster();
  }, 350);
}

// ---------- Sohbet ----------

const sohbetler = new Map();   // film başına son mesajlar ve yarım kalan taslak
const sohbet = id => { if (!sohbetler.has(id)) sohbetler.set(id, { surum: null, mesajlar: null, taslak: '', spoiler: false, hata: false, yanit: null, menu: 0 }); return sohbetler.get(id); };
const okunan = () => +yazar.oku('fk_okunan') || 0;

function sohbetKutusu(id, sinif) {
  const s = sohbet(id);
  return `<section class="sohbet" data-sohbet="${id}">
    <div class="${sinif}"><h2>Sohbet</h2><div class="mesajlar" role="log" aria-label="Sohbet mesajları" tabindex="0"></div></div>
    <form class="${sinif} yazma" data-form="mesaj" data-id="${id}">
      <div class="yanit-cubugu" ${s.yanit ? '' : 'hidden'}>${yanitCubugu(s, id)}</div>
      <input class="mesaj" data-mesaj="${id}" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Mesaj yaz" aria-label="Mesaj" value="${esc(s.taslak)}">
      <button class="yuvarlak gonder" aria-label="Gönder">${ik('gonder')}</button>
      <button type="button" class="spoiler-d" data-is="spoiler" data-id="${id}" aria-pressed="${s.spoiler}">${ik('tamam')}Spoiler içeriyor</button></form></section>`;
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
    ? '<p class="balon silik"><span class="gizli" aria-hidden="true">Bu filmin sonunda olanlar</span><span class="not">Spoiler, puan verince açılır</span></p>'
    : `<div class="balon">${alt}${esc(m.metin)}${m.spoiler ? ' <span class="etiket">Spoiler</span>' : ''}</div>`;
  if (kilitli && !silinir) return `<div class="satir">${b}</div>`;   // okuyamadığı mesaja yanıt veremez
  return `<div class="satir">${b}<button class="uc-nokta" type="button" data-is="mesaj-sec" data-id="${m.id}" data-film="${id}" aria-label="${m.ben ? 'Mesajın' : esc(m.ad) + ' mesajı'} için seçenekler" aria-expanded="${acik}">${ik('nokta')}</button></div>
    <div class="mesaj-islem" ${acik ? '' : 'hidden'}>${kilitli ? '' : `<button class="metin" data-is="yanitla" data-id="${m.id}" data-film="${id}">Yanıtla</button>`}${
      silinir ? `<button class="metin sil" data-is="mesaj-sil" data-id="${m.id}" data-film="${id}" data-onay="Silinsin mi?">Sil</button>` : ''}</div>`;
}

function mesajlariCiz(id, sonaIn) {
  const s = sohbet(id);
  for (const k of document.querySelectorAll(`[data-sohbet="${id}"] .mesajlar`)) {
    const sonda = sonaIn || !k.childElementCount || k.scrollHeight - k.scrollTop - k.clientHeight < 60;
    if (!s.mesajlar) k.innerHTML = `<p class="soluk">${s.hata ? 'Sohbet yüklenemedi, yeniden deneniyor.' : 'Yükleniyor'}</p>`;
    else if (!s.mesajlar.length) k.innerHTML = '<p class="soluk">İlk mesajı sen yaz. Filmi izlemeyenler için spoiler olan mesajını işaretle.</p>';
    else k.innerHTML = s.mesajlar.map((m, i) => {
      const once = s.mesajlar[i - 1], devam = once && once.ad === m.ad && new Date(m.zaman) - new Date(once.zaman) < 300000;
      const silinir = m.ben || D.ben.yonetici;
      return `<div data-m="${m.id}" class="m ${m.ben ? 'ben' : ''} ${devam ? 'devam' : ''}">${m.ben || devam ? '' : kisi(m.ad)}
        ${devam ? '' : `<small>${m.ben ? '' : `<b>${esc(m.ad)}</b> `}${mesajZamani(m.zaman)}</small>`}
        ${balon(m, id, silinir, s.menu === m.id)}</div>`;
    }).join('');
    if (sonda) k.scrollTop = k.scrollHeight;
  }
}

function mesajAl(id, y, sonaIn) {
  const s = sohbet(id), ilk = !s.mesajlar;
  s.hata = false;
  if (y.mesajlar) { s.surum = y.surum; s.mesajlar = y.mesajlar; }
  if (y.mesajlar || ilk) mesajlariCiz(id, sonaIn || ilk);
  // Yalnızca haftanın filmi okunmamış işareti üretir
  const son = s.mesajlar?.at(-1)?.id || 0;
  if (D?.haftanin?.id === id && son > okunan()) yazar.yaz('fk_okunan', son);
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
function okunmamisCiz() {
  isaretle('hafta', 'Bu hafta', !!D?.haftanin && D.haftanin.sonMesaj > okunan() && sayfa() !== 'hafta', 'yeni mesaj var');
  // Adaylar: bu telefonda henüz görülmemiş, başkasının önerdiği film
  if (!D) return isaretle('adaylar', 'Adaylar', false);
  const simdiki = D.adaylar.map(a => a.id);
  let gorulen; try { gorulen = JSON.parse(yazar.oku('fk_gorulen')); } catch { /* bozuk kayıt yok sayılır */ }
  if (!Array.isArray(gorulen) || sayfa() === 'adaylar') {   // ilk açılışta eskiler yeni sayılmaz
    if (JSON.stringify(gorulen) !== JSON.stringify(simdiki)) yazar.yaz('fk_gorulen', JSON.stringify(simdiki));
    gorulen = simdiki;
  }
  isaretle('adaylar', 'Adaylar', D.adaylar.some(a => !a.benimOnerim && !gorulen.includes(a.id)), 'yeni öneri var');
}

// ---------- Bildirimler ----------

const TERCIHLER = [['film', 'Haftanın filmi belli olunca'], ['hatirlatma', 'Oy vermediysem, bitmesine 3 saat kala'], ['mesaj', 'Sohbete mesaj gelince'], ['oneri', 'Yeni film önerilince']];
const iosTarayici = /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone;
let abonelik = null;       // bu telefonun bildirim kaydı
let kayitOkundu = false;   // okunana kadar "kapalı" sanılıp kart bir an görünmesin

function bildirimDurumu() {
  if (!D?.bildirim) return 'yok';                       // veritabanı henüz güncellenmemiş
  if (!('PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator)) return iosTarayici ? 'ekle' : 'desteksiz';
  if (!D.bildirim.anahtar) return 'yok';
  if (Notification.permission === 'denied') return 'engelli';
  if (Notification.permission !== 'granted') return 'kapali';
  return abonelik ? 'acik' : kayitOkundu ? 'kapali' : 'yok';
}

const anahtarBayt = () => Uint8Array.from(atob(D.bildirim.anahtar.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
async function aboneKaydet(a) {
  const { endpoint, keys } = a.toJSON();
  await cagir('fk_abone', { p_token: token, p_adres: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  abonelik = a;
}

// Telefon bu kaydı ara sıra değiştirebilir; her açılışta bir kez eşitlenir.
let eslendi = false;
async function bildirimEsle() {
  if (eslendi || !D?.bildirim?.anahtar || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
  eslendi = true;
  try { abonelik = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* kayıt yok sayılır */ }
  kayitOkundu = true;
  if (!token) return;
  if (!abonelik) { ciz(); izinSonradanVerildi(); return; }   // izin var ama kayıt yok: kart şimdi görünür
  try { await aboneKaydet(abonelik); } catch { eslendi = false; }
}

// Chrome bazen izin penceresini hiç açmadan isteği engeller; ne yapılacağı burada anlatılır.
const izinAdimlari = () => /Android/.test(navigator.userAgent)
  ? `<ol class="adimlar"><li>Adres çubuğunun solundaki simgeye dokun (üstü çizili zil ya da ayar simgesi).</li>
      <li><b>İzinler</b> ya da <b>Bildirimler</b> satırını aç, bildirimlere <b>izin ver</b>.</li>
      <li>Buraya dön. İzin gelince bildirimler kendiliğinden açılır.</li></ol>
      <p class="soluk kucuk-yazi">Simge ya da satır yoksa: Chrome'da üç nokta, Ayarlar, Site ayarları, Bildirimler. Oradan ${esc(location.host)} için izin ver. Telefon ayarlarında Chrome'un bildirimleri de açık olmalı.</p>`
  : `<ol class="adimlar"><li>Telefonun ya da tarayıcının ayarlarında Film Kulübü için bildirimlere izin ver.</li><li>Uygulamayı kapatıp yeniden aç.</li></ol>`;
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
}

async function bildirimKapat() {
  yazar.yaz('fk_bildirim_istedi', null);
  const a = abonelik; abonelik = null;
  if (!a) return;
  try { await cagir('fk_abone_sil', { p_token: token, p_adres: a.endpoint }); } finally { await a.unsubscribe().catch(() => {}); }
}

function bildirimDavetKarti() {
  if (!['kapali', 'engelli'].includes(bildirimDurumu()) || yazar.oku('fk_bildirim_sonra')) return '';
  return `<section class="kart"><h2>Haberin olsun</h2><p class="soluk">Haftanın filmi, yeni öneriler ve sohbet mesajları için bildirim al.</p>
    <div class="yan-yana"><button class="d" data-is="bildirim-ac">${ik('zil')}Bildirimleri aç</button><button class="d ikinci kucuk" data-is="bildirim-sonra">Şimdi değil</button></div></section>`;
}

function bildirimAyari() {
  const d = bildirimDurumu();
  if (d === 'yok') return '';
  const metin = { ekle: "iPhone'da bildirim için uygulamayı ana ekrana ekle (Paylaş, sonra Ana Ekrana Ekle) ve oradan aç.", desteksiz: 'Bu tarayıcı bildirimleri desteklemiyor.',
    engelli: '' }[d];
  return `<h3>Bildirimler</h3>${metin ? `<p class="soluk" style="margin-top:6px">${metin}</p>`
    : d === 'engelli' ? `<p class="soluk" style="margin-top:6px">Bildirim izni kapalı.</p><div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="izin-yardim">Nasıl açılır?</button></div>`
    : d === 'kapali' ? `<div class="dugmeler" style="margin-top:10px"><button class="d ikinci" data-is="bildirim-ac">${ik('zil')}Bu telefonda bildirimleri aç</button></div>`
    : `<div class="secimler">${TERCIHLER.map(([k, ad]) => `<label class="secim"><span>${ad}</span><input type="checkbox" role="switch" data-tercih="${k}" ${D.bildirim.tercih[k] ? 'checked' : ''}></label>`).join('')}</div>
       <button class="metin" data-is="bildirim-kapat">Bu telefonda bildirimleri kapat</button>`}`;
}

// ---------- Pencereler ----------

function pencereAc(html) {
  if (pencere.contains($('#bildirim'))) document.body.append($('#bildirim'));
  pencere.innerHTML = `<button class="kapat yuvarlak" type="button" data-is="kapat" aria-label="Kapat">${ik('kapat')}</button><div class="pencere">${html}</div>`;
  if (!pencere.open) pencere.showModal();
  pencere.scrollTop = 0;
  sohbetleriKur();
}
const kayitBul = id => [D.haftanin, ...D.adaylar, ...D.izlenenler].find(x => x?.id === id);

const uyari = (baslik, metin) => `<div class="uyari">${ik('bilgi')}<div><b>${baslik}</b><p>${metin}</p></div></div>`;
const filmBilgisi = (imdb, f) => `<div class="kunyeli">${afis(imdb, filmAdi(f), 'medium')}<div>
    ${f.trAd ? `<p><b>${esc(f.ad)}</b></p>` : ''}<p>${kunye(f)}</p>
    ${f.yonetmen ? `<p><span class="soluk">Yönetmen</span><br>${esc(f.yonetmen)}</p>` : ''}
    ${f.oyuncular ? `<p><span class="soluk">Oyuncular</span><br>${esc(f.oyuncular)}</p>` : ''}
    <p>${imdbLink(imdb, f)}</p></div></div>
  ${f.ozet ? `<p class="ozet" lang="en">${esc(f.ozet)}</p>` : ''}`;

function detayAc(id) {
  const k = kayitBul(id); if (!k) return;
  const aday = 'oyum' in k;
  pencereAc(`<h2 id="pencereBaslik">${esc(filmAdi(k.film))}</h2>${filmBilgisi(k.imdb, k.film)}
    <div class="oyuk alinti">${kisi(k.oneren)}<div><b>${esc(k.oneren)} önerdi</b>${k.aciklama ? `<p>${esc(k.aciklama)}</p>` : ''}</div></div>
    <div class="dugmeler">${aday
      ? `<button class="d" data-is="oy" data-id="${k.id}">${k.oyum ? 'Oyumu geri al' : 'Oy ver'}</button>
         ${k.benimOnerim || D.ben.yonetici ? `<button class="d ikinci" data-is="geri-cek" data-id="${k.id}">${k.benimOnerim ? 'Önerimi geri çek' : 'Adaylıktan çıkar'}</button>` : ''}`
      : `<button class="d" data-is="puan" data-id="${k.id}">${k.benim ? `Puanın ${k.benim.puan}, değiştir` : 'İzledim, puan ver'}</button>`}</div>
    ${!aday ? (k.puanlar ? `<div style="margin-top:28px">${puanListesi(k)}</div>` : '<p class="bilgi">Puanlar ve yorumlar, sen puan verince açılır.</p>') + (k === D.haftanin ? '' : sohbetKutusu(k.id, 'oyuk')) : ''}`);
}

function puanAc(id) {
  const k = kayitBul(id); if (!k) return;
  const p = k.benim?.puan || 0;
  pencereAc(`<h2 id="pencereBaslik">${esc(filmAdi(k.film))}</h2>
    <form data-form="puan" data-id="${k.id}" data-puan="${p}">
      <fieldset class="puan-sec" style="margin-top:18px"><legend>10 üzerinden puanın</legend><div>${Array.from({ length: 10 }, (_, i) =>
        `<button type="button" class="koltuk ${i < p ? 'dolu' : ''}" data-is="koltuk" data-n="${i + 1}" aria-pressed="${i + 1 === p}">${i + 1}</button>`).join('')}</div></fieldset>
      <label for="yorum">Yorumun <small>(isteğe bağlı, yalnızca puan verenler görür)</small></label>
      <textarea id="yorum" maxlength="1000">${esc(k.benim?.yorum)}</textarea>
      <div class="dugmeler"><button class="d" ${p ? '' : 'disabled'}>Puanı kaydet</button></div></form>`);
}

let onerilecek = null;
async function onerAc(id) {
  const kisa = arama.sonuc?.find(m => m.id === id);
  onerilecek = null;
  pencereAc(`<h2 id="pencereBaslik">${esc(kisa?.name)}</h2><p class="bilgi">Film bilgileri geliyor</p>`);
  let m = kisa;
  try { const y = await fetch(`${CINEMETA}/meta/movie/${id}.json`); if (y.ok) m = (await y.json()).meta || kisa; } catch { /* kısa bilgiyle devam */ }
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
        <label for="neden">Neden bu film? <small>(isteğe bağlı)</small></label><textarea id="neden" maxlength="280"></textarea>
        <div class="dugmeler"><button class="d">Bu filmi öner</button></div></form>`}`);
}

const davetLinki = () => `${location.origin}${location.pathname}#davet=${D.kulup.davet}`;

const sayac = (id, ad, n) => `<div><label id="${id}L">${ad}</label><div class="sayac" role="group" aria-labelledby="${id}L">
  <button type="button" data-is="sayac" data-n="-1" aria-label="Azalt">−</button><output id="${id}">${n}</output><button type="button" data-is="sayac" data-n="1" aria-label="Artır">+</button></div></div>`;

function profilAc() {
  const k = D.kulup, y = D.ben.yonetici;
  pencereAc(`<h2 id="pencereBaslik">${esc(k.ad)}</h2>
    <h3>Davet kodu</h3>
    <div class="kod-satir"><span class="kod">${esc(k.davet)}</span><button class="d kucuk" data-is="davet">${ik('paylas')}Linki paylaş</button></div>
    ${bildirimAyari()}
    <h3>Görünüm</h3>
    <div class="ray" role="group" aria-label="Görünüm"><button type="button" data-is="tema" aria-label="Açık ya da koyu temaya geç">${ik('tema')}</button>
      ${ZEMINLER.map(([id, ad]) => `<button type="button" data-is="zemin" data-z="${id}" title="${ad}" aria-label="Zemin: ${ad}"><i class="r-${id}"></i></button>`).join('')}</div>
    <h3>${D.uyeler.length} üye</h3>
    <ul class="uyeler">${D.uyeler.map(u => {
      const kurucu = u.id === D.uyeler.find(x => x.yonetici)?.id, islem = y && u.id !== D.ben.id && !kurucu;
      const d = (i, ad, onay, sil) => `<button class="metin ${sil ? 'sil' : ''}" data-is="yonet" data-islem="${i}" data-uye="${u.id}" data-onay="${onay}">${ad}</button>`;
      return `<li>${kisi(u.ad)}<span>${esc(u.ad)}${u.id === D.ben.id ? ' (sen)' : ''}${u.yonetici ? `<br><span class="soluk kucuk-yazi">${kurucu ? 'Kurucu yönetici' : 'Yönetici'}</span>` : ''}</span>${
        islem ? `<button class="uc-nokta" type="button" data-is="uye-sec" aria-label="${esc(u.ad)} için seçenekler" aria-expanded="false">${ik('nokta')}</button>
        <div class="islemler" hidden>${u.yonetici ? d('yonetici_al', 'Yöneticiliği kaldır', 'Kaldırılsın mı?') : d('yonetici_yap', 'Yönetici yap', 'Yönetici olsun mu?')}${d('pin_sifirla', 'PIN sıfırla', 'PIN sıfırlansın mı?')}${d('uye_cikar', 'Çıkar', 'Üye çıksın mı?', 1)}</div>` : ''}</li>`;
    }).join('')}</ul>
    <h3>Kurallar</h3>
    <p class="soluk" style="margin-top:6px">Oylama her ${GUNLER[k.gun]} ${saatYaz(k.saat)}'${SAAT_EKI[k.saat]} biter. Herkesin ${k.oySiniri} oyu ve aynı anda ${k.oneriSiniri} önerisi olabilir. Eşitlikte, filmi en uzun süredir seçilmeyen üyenin önerisi kazanır. ${k.bekleme} oylamada seçilmeyen film listeden düşer.</p>
    ${y ? `<h3>Yönetim</h3><form data-form="ayar" style="margin-top:10px">
      <label for="aAd">Kulüp adı</label><input id="aAd" maxlength="40" value="${esc(k.ad)}">
      <div class="ikili"><div><label for="aGun">Kapanış günü</label><select id="aGun">${[1, 2, 3, 4, 5, 6, 0].map(g => `<option value="${g}" ${g === k.gun ? 'selected' : ''}>${GUNLER[g]}</option>`).join('')}</select></div>
      <div><label for="aSaat">Saati</label><select id="aSaat">${Array.from({ length: 24 }, (_, s) => `<option value="${s}" ${s === k.saat ? 'selected' : ''}>${saatYaz(s)}</option>`).join('')}</select></div>
      ${sayac('aOy', 'Kişi başı oy', k.oySiniri)}${sayac('aOneri', 'Kişi başı öneri', k.oneriSiniri)}</div>
      <div class="dugmeler"><button class="d">Ayarları kaydet</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="simdi_kapat" data-onay="Emin misin? Geri alınamaz">Oylamayı şimdi bitir</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="davet_yenile" data-onay="Eski link çalışmaz olacak, yenile">Davet kodunu yenile</button></div></form>` : ''}
    <div class="dugmeler"><button class="metin sil" data-is="cikis" data-onay="Çıkmak için yeniden dokun">Bu telefondan çıkış yap</button></div>`);
  gorunumUygula();
}

// ---------- Görünüm ----------

const ZEMINLER = [['tas', 'Taş'], ['kahve', 'Kahve'], ['gok', 'Günün saati'], ['afis', 'Haftanın afişi']];
const gorunum = () => { try { return JSON.parse(yazar.oku('fk_gorunum')) || {}; } catch { return {}; } };
const koyuMu = g => g.tema === 'dark' || (g.tema !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const gokRenkleri = h => h >= 21 || h < 5 ? ['#0c1030', '#3a2a7a', '#14407a', '#5a2a6e', '#07091c'] : h < 8 ? ['#ffb49a', '#c8a6ff', '#8fc6ff', '#ffd8a8', '#e9b8c8']
  : h < 17 ? ['#5fb0ff', '#a6ecff', '#b7a0ff', '#ffd2e2', '#8fbff5'] : ['#6a45ff', '#d04fd8', '#ff7d98', '#2f6df2', '#7b4fe0'];
function gorunumUygula() {
  const g = gorunum(), r = document.documentElement, film = D?.haftanin?.imdb;
  if (g.tema) r.dataset.theme = g.tema; else delete r.dataset.theme;
  if (film) r.style.setProperty('--afis', `url("https://images.metahub.space/poster/medium/${film}/img")`); else r.style.removeProperty('--afis');
  const secili = ZEMINLER.some(([id]) => id === g.zemin) ? g.zemin : 'tas';
  const etkin = secili === 'afis' && !film ? 'tas' : secili;   // henüz haftanın filmi yoksa
  r.className = 'zemin-' + etkin;
  gokRenkleri(new Date().getHours()).forEach((v, i) => r.style.setProperty('--gok' + i, v));
  $('meta[name=theme-color]').content = koyuMu(g) ? '#3a332d' : etkin === 'kahve' ? '#f3e6d5' : '#eeeae3';
  for (const b of document.querySelectorAll('[data-z]')) b.setAttribute('aria-pressed', b.dataset.z === secili);
}
function gorunumDegistir(yeni) {
  const is = () => { yazar.yaz('fk_gorunum', JSON.stringify({ ...gorunum(), ...yeni })); gorunumUygula(); };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(is); else is();
}

// ---------- Giriş ----------

function girisCiz(hata = '') {
  $('#alt').hidden = true; gorunumUygula();
  const kod = decodeURIComponent((location.hash.match(/^#davet=(.+)/) || [])[1] || '') || yazar.oku('fk_davet') || '';
  const eski = { ad: $('#gAd')?.value ?? '', kod: $('#gKod')?.value ?? kod };
  icerik.innerHTML = `<div class="sayfa"><header class="kart bas"><span class="yuvarlak">${ik('bilet')}</span><div><h1>Film Kulübü</h1><p>Öner, oyla, izle, puanla</p></div></header>
    <section class="kart"><form data-form="giris">
      <label for="gKod">Davet kodu</label><input id="gKod" required autocapitalize="characters" autocomplete="off" value="${esc(eski.kod)}">
      <label for="gAd">Adın</label><input id="gAd" required maxlength="24" autocomplete="nickname" value="${esc(eski.ad)}">
      <label for="gPin">4 haneli PIN</label>
      <input id="gPin" required type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" aria-describedby="gPinNot">
      <p id="gPinNot" class="soluk kucuk-yazi" style="margin-top:8px">İlk girişte kendin belirle. Başka telefondan girerken aynısını yaz.</p>
      ${hata ? `<p class="hata" role="alert">${esc(hata)}</p>` : ''}
      <div class="dugmeler"><button class="d">Kulübe gir</button></div></form></section>
    <details class="kart" style="padding-block:8px"><summary>Ana ekrana ekle</summary>
      <p class="soluk">iPhone: Safari'de Paylaş düğmesi, sonra Ana Ekrana Ekle. Ana ekrandan ilk açılışta aynı kod, ad ve PIN'le bir kez daha girersin.</p>
      <p class="soluk" style="margin:8px 0 12px">Android: Chrome menüsü, sonra Ana ekrana ekle.</p></details></div>`;
}

// ---------- Yönlendirme ve olaylar ----------

const SAYFALAR = { hafta: haftaCiz, adaylar: adaylarCiz, oner: onerCiz, izlenenler: izlenenlerCiz };
const sayfa = () => SAYFALAR[location.hash.slice(1)] ? location.hash.slice(1) : 'hafta';
let sonSayfa = '';

function ciz() {
  if (!D) return;
  cizimBekliyor = false;
  const s = sayfa();
  $('#alt').hidden = false; document.title = D.kulup.ad; gorunumUygula();
  for (const a of document.querySelectorAll('#alt a')) a.hash === '#' + s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  // Yazarken arama kutusu yeniden çizilmesin
  if (s === 'oner' && s === sonSayfa && document.activeElement?.id === 'ara') { $('#sonuclar').innerHTML = sonucCiz(); return; }
  const odak = document.activeElement?.dataset;
  const anahtar = icerik.contains(document.activeElement) && odak?.id ? `[data-is="${odak.is}"][data-id="${odak.id}"]` : '';
  icerik.innerHTML = SAYFALAR[s]();
  if (s !== sonSayfa) { scrollTo(0, 0); sonSayfa = s; }
  else if (anahtar) icerik.querySelector(anahtar)?.focus({ preventScroll: true });
  if (!pencere.open) sohbetleriKur();
  okunmamisCiz();
}

const ISLER = {
  kapat: () => pencere.close(),
  profil: profilAc,
  tema: () => gorunumDegistir({ tema: koyuMu(gorunum()) ? 'light' : 'dark' }),
  zemin: d => { gorunumDegistir({ zemin: d.dataset.z }); if (d.dataset.z === 'afis' && !D.haftanin) bildir('Haftanın filmi seçilince zemin onun afişi olacak.'); },
  sayac(d) { const o = d.parentElement.querySelector('output'); o.value = Math.min(20, Math.max(1, +o.value + +d.dataset.n)); },
  detay: d => detayAc(d.dataset.id),
  puan: d => puanAc(d.dataset.id),
  sirala: d => { siralama = d.dataset.k; ciz(); },
  'oner-ac': d => onerAc(d.dataset.id),
  koltuk(d) {
    const n = +d.dataset.n, f = d.closest('form');
    f.dataset.puan = n;
    for (const k of f.querySelectorAll('.koltuk')) { k.classList.toggle('dolu', +k.dataset.n <= n); k.setAttribute('aria-pressed', +k.dataset.n === n); }
    f.querySelector('.d').disabled = false;
  },
  oy: d => dugmeyle(d, async () => {
    const a = D.adaylar.find(x => x.id === d.dataset.id);
    if (!a) return;
    await islem('fk_oy', { p_oneri: a.id, p_ver: !a.oyum });
    if (pencere.open) pencere.close();
  }),
  'geri-cek': d => onayla(d, 'Geri çekmek için yeniden dokun', () => dugmeyle(d, async () => {
    await islem('fk_geri_cek', { p_oneri: d.dataset.id }); pencere.close(); bildir('Film adaylardan çıktı.');
  })),
  yonet: d => onayla(d, d.dataset.onay, () => dugmeyle(d, async () => {
    const i = d.dataset.islem;
    await islem('fk_yonet', { p_islem: i, p_veri: d.dataset.uye ? { uye: d.dataset.uye } : {} });
    if (i === 'simdi_kapat') { pencere.close(); location.hash = '#hafta'; bildir('Haftanın filmi belli oldu.'); return; }
    const y = pencere.scrollTop; profilAc(); pencere.scrollTop = y;
    bildir({ yonetici_yap: 'Yönetici yapıldı.', yonetici_al: 'Yöneticiliği kaldırıldı.', pin_sifirla: 'PIN sıfırlandı. İlk girişte yazacağı PIN yenisi olacak.', uye_cikar: 'Üye çıkarıldı.', davet_yenile: 'Davet kodu yenilendi.' }[i]);
  })),
  spoiler(d) { const s = sohbet(d.dataset.id); s.spoiler = !s.spoiler; d.setAttribute('aria-pressed', s.spoiler); },
  'mesaj-sec'(d) {
    const s = sohbet(d.dataset.film), kutu = d.closest('.mesajlar'), n = +d.dataset.id;
    s.menu = s.menu === n ? 0 : n;
    for (const m of kutu.querySelectorAll('.m')) {
      const ac = +m.dataset.m === s.menu, i = m.querySelector('.mesaj-islem');
      if (i) { i.hidden = !ac; m.querySelector('.uc-nokta').setAttribute('aria-expanded', ac); if (ac) i.scrollIntoView({ block: 'nearest' }); }
    }
  },
  yanitla(d) {
    const s = sohbet(d.dataset.film), m = s.mesajlar.find(x => x.id === +d.dataset.id);
    if (!m) return;
    s.menu = 0; mesajlariCiz(d.dataset.film);
    yanitSec(d.dataset.film, { id: m.id, ad: m.ben ? 'Sen' : m.ad, metin: m.metin });
  },
  'yanit-iptal': d => yanitSec(d.dataset.film, null),
  'mesaja-git'(d) {
    const h = d.closest('.mesajlar').querySelector(`[data-m="${d.dataset.id}"]`);
    if (!h) return bildir('Bu mesaj artık listede yok.');
    h.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    h.classList.remove('vurgu'); void h.offsetWidth; h.classList.add('vurgu');
  },
  'uye-sec'(d) {
    const i = d.parentElement.querySelector('.islemler'), ac = i.hidden;
    for (const x of pencere.querySelectorAll('.islemler')) { x.hidden = true; x.parentElement.querySelector('.uc-nokta').setAttribute('aria-expanded', 'false'); }
    i.hidden = !ac; d.setAttribute('aria-expanded', ac);
  },
  'mesaj-sil': d => onayla(d, d.dataset.onay, () => dugmeyle(d, async () => mesajAl(d.dataset.film, await cagir('fk_mesaj_sil', { p_token: token, p_mesaj: +d.dataset.id })))),
  'bildirim-ac': d => dugmeyle(d, async () => { if (!await bildirimAc()) return ciz(); ciz(); if (pencere.open) profilAc(); bildir('Bildirimler açıldı.'); }),
  'izin-yardim': izinYardimi,
  'bildirim-kapat': d => dugmeyle(d, async () => { await bildirimKapat(); yazar.yaz('fk_bildirim_sonra', '1'); ciz(); profilAc(); bildir('Bu telefona bildirim gelmeyecek.'); }),
  'bildirim-sonra': () => { yazar.yaz('fk_bildirim_sonra', '1'); ciz(); bildir('Profilinden istediğin zaman açabilirsin.'); },
  async davet() {
    const url = davetLinki(), text = `${D.kulup.ad} seni bekliyor. Film öner, oyla, puanla:`;
    if (navigator.share) { try { await navigator.share({ title: D.kulup.ad, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text} ${url}`); bildir('Davet linki kopyalandı.'); } catch { bildir(url); }
  },
  cikis: d => onayla(d, d.dataset.onay, async () => {
    const t = token;
    try { await bildirimKapat(); } catch { /* kayıt oturumla birlikte geçersiz kalır */ }
    oturumuKapat();
    try { await cagir('fk_cikis', { p_token: t }); } catch { /* telefon zaten çıkmış durumda */ }
  })
};

// Geri alınamayan işler ikinci dokunuş ister.
function onayla(d, soru, is) {
  if (d.dataset.emin) return is();
  const eski = d.textContent;
  d.dataset.emin = '1'; d.textContent = soru;
  setTimeout(() => { if (d.isConnected && !d.disabled) { delete d.dataset.emin; d.textContent = eski; } }, 4000);
}

const FORMLAR = {
  async mesaj(f) {
    const id = f.dataset.id, s = sohbet(id), g = f.querySelector('.mesaj'), metin = g.value.trim();
    if (!metin) return;
    const y = await cagir('fk_mesaj_yaz', { p_token: token, p_oneri: id, p_metin: metin, p_spoiler: s.spoiler, p_yanit: s.yanit?.id ?? null });
    yanitSec(id, null);
    // İstek sürerken yazılmaya başlanan yeni mesaj silinmesin
    if (g.value.trim() === metin) { g.value = ''; s.taslak = ''; }
    s.spoiler = false; f.querySelector('.spoiler-d').setAttribute('aria-pressed', 'false');
    mesajAl(id, y, true);
  },
  async giris() {
    const kod = $('#gKod').value.trim(), y = await cagir('fk_katil', { p_davet: kod, p_ad: $('#gAd').value, p_pin: $('#gPin').value });
    if (y.hata) return girisCiz(y.hata);
    token = y.token; yazar.yaz('fk_token', token); yazar.yaz('fk_davet', kod);
    history.replaceState(null, '', location.pathname); sonSayfa = '';
    await yenile();
  },
  async oner() {
    await islem('fk_oner', { p_film: { ...onerilecek, trAd: $('#trAd').value }, p_aciklama: $('#neden').value });
    pencere.close(); arama = { q: '', sonuc: null, hata: '' };
    location.hash = '#adaylar'; bildir('Önerin adaylara eklendi.');
  },
  async puan(f) {
    await islem('fk_puanla', { p_oneri: f.dataset.id, p_puan: +f.dataset.puan, p_yorum: $('#yorum').value });
    if (kayitBul(f.dataset.id) === D.haftanin) pencere.close(); else detayAc(f.dataset.id);
    bildir('Puanın kaydedildi.');
  },
  async ayar() {
    const v = { ad: $('#aAd').value, oySiniri: +$('#aOy').value, oneriSiniri: +$('#aOneri').value };
    const gun = +$('#aGun').value, saat = +$('#aSaat').value;
    if (gun !== D.kulup.gun || saat !== D.kulup.saat) Object.assign(v, { gun, saat });
    await islem('fk_yonet', { p_islem: 'ayar', p_veri: v });
    const yer = pencere.scrollTop; profilAc(); pencere.scrollTop = yer; bildir('Ayarlar kaydedildi.');
  }
};

document.addEventListener('click', e => {
  if (e.target === pencere) return pencere.close();
  const d = e.target.closest('[data-is]');
  if (d) ISLER[d.dataset.is]?.(d);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target; dugmeyle(f.querySelector('.d:not([type=button]), .gonder'), () => FORMLAR[f.dataset.form](f));
});
document.addEventListener('input', e => {
  if (e.target.id === 'ara') ara(e.target.value);
  if (e.target.dataset.mesaj) sohbet(e.target.dataset.mesaj).taslak = e.target.value;
});
// Gönder'e dokununca klavye açık kalsın
document.addEventListener('pointerdown', e => { if (e.target.closest('.gonder, .spoiler-d, .yanit-iptal')) e.preventDefault(); });
document.addEventListener('mousedown', e => { if (e.target.closest('.gonder, .spoiler-d, .yanit-iptal')) e.preventDefault(); });
document.addEventListener('focusout', () => setTimeout(() => { if (cizimBekliyor && !document.activeElement?.dataset.mesaj) ciz(); }, 400));
pencere.addEventListener('close', () => { if (D) sohbetleriKur(); });
document.addEventListener('change', async e => {
  const k = e.target.dataset.tercih;
  if (!k) return;
  const kutu = e.target;
  try { durumAl(await cagir('fk_tercih', { p_token: token, p_tur: k, p_acik: kutu.checked })); }
  catch (h) { kutu.checked = !kutu.checked; bildir(h.message); }
});
// Bildirime dokununca açık uygulama ilgili bölüme geçer
navigator.serviceWorker?.addEventListener('message', e => {
  if (!SAYFALAR[e.data?.sayfa]) return;
  if (pencere.open) pencere.close();
  if (sayfa() !== e.data.sayfa) location.hash = '#' + e.data.sayfa;
  yenile().catch(() => {});
});
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', gorunumUygula);
if ('Notification' in window) {
  navigator.permissions?.query({ name: 'notifications' }).then(p => { p.onchange = izinSonradanVerildi; }).catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) izinSonradanVerildi(); });   // ayarlardan dönünce
}
addEventListener('hashchange', () => { if (pencere.open) pencere.close(); if (D) ciz(); else if (!token) girisCiz(); });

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

const sessizYenile = () => { if (!document.hidden) yenile().catch(() => {}); };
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
  if (!token) return girisCiz();
  try { await yenile(); }
  catch (e) {
    if (!token) return;
    icerik.innerHTML = `<div class="sayfa" style="padding-top:30vh"><section class="kart"><p>${esc(e.message)}</p><div class="dugmeler"><button class="d" id="tekrar">Yeniden dene</button></div></section></div>`;
    $('#tekrar').onclick = basla;
  }
}
basla();
}
