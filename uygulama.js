'use strict';
{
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

async function yenile() {
  if (!token) return;
  if (durumAl(await cagir('fk_durum', { p_token: token }))) ciz();
}

function oturumuKapat() {
  token = null; D = null; yazar.yaz('fk_token', null);
  if (pencere.open) pencere.close();
  girisCiz();
}

let bildirimSuresi;
function bildir(t) {
  const b = $('#bildirim');
  // Açık <dialog> sayfanın üstünde kalır; ileti görünsün diye içine taşınır.
  (pencere.open ? pencere : document.body).append(b);
  b.textContent = t; b.classList.add('acik');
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
const kunye = f => [f.yil, f.sure, f.tur].filter(Boolean).map(esc).join(', ');
const basHarf = ad => [...ad.trim().split(/\s+/)].slice(0, 2).map(x => [...x][0]).join('').toLocaleUpperCase('tr');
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
  return `<div class="ort">${f.ortalama != null
      ? `<b>${sayi(f.ortalama)}</b><span class="soluk">kulüp ortalaması</span>`
      : `<span class="soluk">Ortalama, ${eksik} kişi daha puan verince görünür.</span>`}</div>
    <ul class="puanlar">${f.puanlar.map(p =>
      `<li><b>${p.puan}</b><span>${esc(p.ad)}${p.ben ? ' (sen)' : ''}</span>${p.yorum ? `<p>${esc(p.yorum)}</p>` : ''}</li>`).join('')}</ul>`;
}

// ---------- Sayfalar ----------

function haftaCiz() {
  const h = D.haftanin;
  const serit = `<div class="serit"><p><b>Sıradaki film ${kapanisYazi()} belli oluyor</b><span class="soluk">Oylamanın bitmesine <span data-kalan>${kalanYazi()}</span> var</span></p>
    <a class="d kucuk ikinci" style="text-decoration:none" href="#adaylar">Oy ver</a></div>`;
  if (!h) {
    const var_ = D.adaylar.length;
    return `<section class="sahne"><div class="icerik tek bos"><h1>Perde henüz kapalı</h1>
      <p>${var_ ? `${var_} aday yarışıyor. En çok oyu alan, kulübün ilk filmi olacak.` : 'Kulübün ilk filmini seçmek için bir film öner, sonra birlikte oylayın.'}</p>
      <a class="d" style="text-decoration:none" href="${var_ ? '#adaylar' : '#oner'}">${var_ ? 'Adayları gör' : 'İlk filmi öner'}</a></div></section>${serit}`;
  }
  const f = h.film, izledi = new Set(h.izleyen);
  const koltuk = [...h.izleyen, ...D.uyeler.map(u => u.ad).filter(a => !izledi.has(a))];
  return `<section class="sahne"><div class="icerik">
      ${afis(h.imdb, filmAdi(f), 'medium')}
      <div><h1>${esc(filmAdi(f))}</h1>
        ${f.trAd ? `<p class="asil">${esc(f.ad)}</p>` : ''}
        <p class="kunye">${kunye(f)}${f.yonetmen ? `<br>Yönetmen: ${esc(f.yonetmen)}` : ''}</p>
        ${h.aciklama ? `<blockquote>“${esc(h.aciklama)}” <span class="asil">${esc(h.oneren)}</span></blockquote>` : `<p class="kunye">Öneren: ${esc(h.oneren)}</p>`}
        <button class="link" data-is="detay" data-id="${h.id}">Özet ve oyuncular</button>
        <p style="margin-top:14px"><b>${izledi.size ? `${koltuk.length} kişiden ${izledi.size} kişi izledi` : 'Henüz kimse izlemedi'}</b></p>
        <ul class="koltuklar">${koltuk.map(a => `<li class="koltuk ${izledi.has(a) ? 'dolu' : ''}" title="${esc(a)}"><span aria-label="${esc(a)}${izledi.has(a) ? ' izledi' : ' henüz izlemedi'}">${esc(basHarf(a))}</span></li>`).join('')}</ul>
        <button class="d" data-is="puan" data-id="${h.id}">${h.benim ? `Puanın ${h.benim.puan}, değiştir` : 'İzledim, puan ver'}</button>
        ${h.benim ? '' : '<p class="kunye">Diğer puanlar ve yorumlar, sen puan verince açılır.</p>'}
      </div></div></section>
    ${h.puanlar ? `<section class="sonuc">${puanListesi(h)}</section>` : ''}${serit}`;
}

function adaylarCiz() {
  const kullanilan = D.adaylar.filter(a => a.oyum).length, hak = D.kulup.oySiniri;
  return `<div class="sayfa"><h1>Adaylar</h1>
    <div class="oy-durum"><p>Oylama ${kapanisYazi()} bitiyor<br><span class="soluk"><span data-kalan>${kalanYazi()}</span> kaldı</span></p>
      <div><span class="soluk">${hak - kullanilan} oy hakkın kaldı</span><div class="haklar" aria-hidden="true">${Array.from({ length: hak }, (_, i) => `<i class="${i < hak - kullanilan ? 'var' : ''}"></i>`).join('')}</div></div></div>
    ${D.adaylar.length ? `<ul class="liste">${D.adaylar.map(a => `<li>
      <button class="ac" data-is="detay" data-id="${a.id}" aria-label="${esc(filmAdi(a.film))} ayrıntıları">${afis(a.imdb, filmAdi(a.film))}</button>
      <button class="ac" data-is="detay" data-id="${a.id}"><h2>${esc(filmAdi(a.film))}</h2>
        <p class="soluk">${[a.film.yil, a.film.yonetmen].filter(Boolean).map(esc).join(', ')}</p>
        <p class="not">${a.aciklama ? `${esc(a.oneren)}: ${esc(a.aciklama)}` : `Öneren: ${esc(a.oneren)}`}</p>
        ${a.kalan === 1 ? '<p class="soluk">Bu hafta seçilmezse listeden düşer</p>' : ''}</button>
      <button class="oy" data-is="oy" data-id="${a.id}" aria-pressed="${a.oyum}" aria-label="${esc(filmAdi(a.film))}: ${a.oy} oy. ${a.oyum ? 'Oyunu geri al' : 'Oy ver'}"><b>${a.oy}</b>${a.oyum ? 'Oyladın' : 'Oy ver'}</button></li>`).join('')}</ul>`
    : '<p class="bilgi">Henüz aday yok. İlk öneriyi sen yap, arkadaşların oylasın.</p><a class="d" style="text-decoration:none" href="#oner">Film öner</a>'}</div>`;
}

function izlenenlerCiz() {
  const l = [...D.izlenenler];
  if (siralama === 'puan') l.sort((a, b) => (b.ortalama ?? -1) - (a.ortalama ?? -1));
  if (siralama === 'bekleyen') l.sort((a, b) => !!a.benim - !!b.benim);
  return `<div class="sayfa"><h1>İzlenenler</h1>
    ${l.length ? `<div class="sirala" role="group" aria-label="Sıralama">${[['yeni', 'En yeni'], ['puan', 'En sevilen'], ['bekleyen', 'Puanlamadıklarım']]
      .map(([k, a]) => `<button data-is="sirala" data-k="${k}" aria-pressed="${siralama === k}">${a}</button>`).join('')}</div>
    <ul class="liste">${l.map(f => `<li>
      <button class="ac" data-is="detay" data-id="${f.id}" aria-label="${esc(filmAdi(f.film))} ayrıntıları">${afis(f.imdb, filmAdi(f.film))}</button>
      <button class="ac" data-is="detay" data-id="${f.id}"><h2>${esc(filmAdi(f.film))}</h2>
        <p class="soluk">${[f.film.yil, f.film.yonetmen].filter(Boolean).map(esc).join(', ')}</p>
        <p>${f.izleyen.length} kişi puanladı${f.benim ? `, sen ${f.benim.puan} verdin` : ''}</p></button>
      ${f.ortalama != null ? `<span class="orta" aria-label="Ortalama ${sayi(f.ortalama)}">${sayi(f.ortalama)}</span>` : f.benim ? '<span class="soluk">Az puan</span>' : `<button class="d kucuk puanla" data-is="puan" data-id="${f.id}">Puanla</button>`}</li>`).join('')}</ul>`
    : '<p class="bilgi">Haftanın filmi değiştikçe eskileri ortalama puanlarıyla burada birikir. Geç izlediğin filmi de buradan puanlayabilirsin.</p>'}</div>`;
}

function onerCiz() {
  const benim = D.adaylar.filter(a => a.benimOnerim).length, kalan = D.kulup.oneriSiniri - benim;
  return `<div class="sayfa"><h1>Film öner</h1>
    <p class="soluk" style="margin-top:6px">${kalan > 0 ? `${kalan} öneri hakkın var.` : 'Öneri hakkın dolu. Yeni film için adaylardan bir önerini geri çek.'}</p>
    <label for="ara" hidden>Film adı</label>
    <input id="ara" type="search" enterkeyhint="search" autocomplete="off" placeholder="Film adı yaz, Türkçe de olur" aria-label="Film adı" value="${esc(arama.q)}">
    <div id="sonuclar" aria-live="polite">${sonucCiz()}</div></div>`;
}

function sonucCiz() {
  if (arama.hata) return `<p class="bilgi">${esc(arama.hata)}</p>`;
  if (!arama.sonuc) return arama.q.length > 1 ? '<p class="bilgi">Aranıyor</p>' : '';
  if (!arama.sonuc.length) return '<p class="bilgi">Bu adla film bulunamadı. Özgün adını ya da daha kısa bir bölümünü dene.</p>';
  const aday = new Set(D.adaylar.map(a => a.imdb));
  const secilen = new Set([D.haftanin, ...D.izlenenler].filter(Boolean).map(a => a.imdb));
  return `<div class="izgara">${arama.sonuc.map(m => `<button data-is="oner-ac" data-id="${esc(m.id)}">${afis(m.id, m.name)}<b>${esc(m.name)}</b>${esc(m.releaseInfo)}${
    aday.has(m.id) ? '<span class="etiket"> Zaten aday</span>' : secilen.has(m.id) ? '<span class="etiket"> Kulüp seçti</span>' : ''}</button>`).join('')}</div>`;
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

// ---------- Pencereler ----------

function pencereAc(html) {
  if (pencere.contains($('#bildirim'))) document.body.append($('#bildirim'));
  pencere.innerHTML = `<button class="kapat" type="button" data-is="kapat" aria-label="Kapat">×</button><div class="pencere">${html}</div>`;
  if (!pencere.open) pencere.showModal();
  pencere.scrollTop = 0;
}
const kayitBul = id => [D.haftanin, ...D.adaylar, ...D.izlenenler].find(x => x?.id === id);

const filmBilgisi = (imdb, f) => `<div class="kunyeli">${afis(imdb, filmAdi(f), 'medium')}<div>
    ${f.trAd ? `<p><b>${esc(f.ad)}</b></p>` : ''}<p>${kunye(f)}</p>
    ${f.yonetmen ? `<p><span class="soluk">Yönetmen</span><br>${esc(f.yonetmen)}</p>` : ''}
    ${f.oyuncular ? `<p><span class="soluk">Oyuncular</span><br>${esc(f.oyuncular)}</p>` : ''}
    ${f.imdbPuan ? `<p><span class="soluk">IMDb</span> <b>${esc(f.imdbPuan.replace('.', ','))}</b></p>` : ''}</div></div>
  ${f.ozet ? `<p class="ozet" lang="en">${esc(f.ozet)}</p>` : ''}`;

function detayAc(id) {
  const k = kayitBul(id); if (!k) return;
  const aday = 'oyum' in k;
  pencereAc(`<h2 id="pencereBaslik">${esc(filmAdi(k.film))}</h2>${filmBilgisi(k.imdb, k.film)}
    <p class="ozet"><span class="soluk">Öneren</span> ${esc(k.oneren)}${k.aciklama ? `<br>“${esc(k.aciklama)}”` : ''}</p>
    <div class="dugmeler">${aday
      ? `<button class="d" data-is="oy" data-id="${k.id}">${k.oyum ? 'Oyumu geri al' : 'Oy ver'}</button>
         ${k.benimOnerim || D.ben.yonetici ? `<button class="d ikinci" data-is="geri-cek" data-id="${k.id}">${k.benimOnerim ? 'Önerimi geri çek' : 'Adaylıktan çıkar'}</button>` : ''}`
      : `<button class="d" data-is="puan" data-id="${k.id}">${k.benim ? `Puanın ${k.benim.puan}, değiştir` : 'İzledim, puan ver'}</button>`}</div>
    ${!aday ? (k.puanlar ? `<div style="margin-top:28px">${puanListesi(k)}</div>` : '<p class="bilgi">Puanlar ve yorumlar, sen puan verince açılır.</p>') : ''}`);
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
    ${aday ? `<p class="bilgi">Bu film zaten adaylar arasında, öneren ${esc(aday.oneren)}.</p><button class="d" data-is="detay" data-id="${aday.id}">Adayı gör</button>`
    : secildi ? '<p class="bilgi">Kulüp bu filmi zaten seçti, yeniden önerilemez.</p>'
    : dolu ? '<p class="bilgi">Öneri hakkın dolu. Bu filmi önermek için önce adaylardaki bir önerini geri çek.</p>'
    : `<form data-form="oner">
        <label for="trAd">Türkçe adı <small>(isteğe bağlı)</small></label><input id="trAd" maxlength="200" autocomplete="off">
        <label for="neden">Neden bu film? <small>(isteğe bağlı)</small></label><textarea id="neden" maxlength="280"></textarea>
        <div class="dugmeler"><button class="d">Bu filmi öner</button></div></form>`}`);
}

const davetLinki = () => `${location.origin}${location.pathname}#davet=${D.kulup.davet}`;

function profilAc() {
  const k = D.kulup, y = D.ben.yonetici;
  pencereAc(`<h2 id="pencereBaslik">${esc(k.ad)}</h2>
    <h3>Davet kodu</h3><p class="kod">${esc(k.davet)}</p>
    <p class="soluk">Linke dokunan arkadaşın yalnızca adını ve PIN'ini yazar.</p>
    <div class="dugmeler"><button class="d" data-is="davet">Davet linkini paylaş</button></div>
    <h3>${D.uyeler.length} üye</h3>
    <ul class="uyeler">${D.uyeler.map(u => `<li><span>${esc(u.ad)}${u.id === D.ben.id ? ' (sen)' : ''}${u.yonetici ? ', yönetici' : ''}</span>${
      y && u.id !== D.ben.id ? `<button data-is="yonet" data-islem="pin_sifirla" data-uye="${u.id}" data-onay="PIN sıfırlansın mı?">PIN sıfırla</button><button data-is="yonet" data-islem="uye_cikar" data-uye="${u.id}" data-onay="Üye çıksın mı?">Çıkar</button>` : ''}</li>`).join('')}</ul>
    <h3>Kurallar</h3>
    <p style="margin-top:8px">Oylama her ${GUNLER[k.gun]} ${saatYaz(k.saat)}'${SAAT_EKI[k.saat]} biter. Herkesin ${k.oySiniri} oyu ve aynı anda ${k.oneriSiniri} önerisi olabilir. Eşitlikte, filmi en uzun süredir seçilmeyen üyenin önerisi kazanır. ${k.bekleme} oylamada seçilmeyen film listeden düşer.</p>
    ${y ? `<h3>Yönetim</h3><form data-form="ayar">
      <label for="aAd">Kulüp adı</label><input id="aAd" maxlength="40" value="${esc(k.ad)}">
      <div class="ikili"><div><label for="aGun">Kapanış günü</label><select id="aGun">${[1, 2, 3, 4, 5, 6, 0].map(g => `<option value="${g}" ${g === k.gun ? 'selected' : ''}>${GUNLER[g]}</option>`).join('')}</select></div>
      <div><label for="aSaat">Saati</label><select id="aSaat">${Array.from({ length: 24 }, (_, s) => `<option value="${s}" ${s === k.saat ? 'selected' : ''}>${saatYaz(s)}</option>`).join('')}</select></div>
      <div><label for="aOy">Kişi başı oy</label><input id="aOy" type="number" inputmode="numeric" min="1" max="20" required value="${k.oySiniri}"></div>
      <div><label for="aOneri">Kişi başı öneri</label><input id="aOneri" type="number" inputmode="numeric" min="1" max="20" required value="${k.oneriSiniri}"></div></div>
      <div class="dugmeler"><button class="d">Ayarları kaydet</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="simdi_kapat" data-onay="Emin misin? Geri alınamaz">Oylamayı şimdi bitir</button>
      <button type="button" class="d ikinci" data-is="yonet" data-islem="davet_yenile" data-onay="Eski link çalışmaz olacak, yenile">Davet kodunu yenile</button></div></form>` : ''}
    <div class="dugmeler" style="margin-top:26px"><button class="metin" data-is="cikis" data-onay="Çıkmak için yeniden dokun">Bu telefondan çıkış yap</button></div>`);
}

// ---------- Giriş ----------

function girisCiz(hata = '') {
  $('#ust').hidden = $('#alt').hidden = true;
  const kod = decodeURIComponent((location.hash.match(/^#davet=(.+)/) || [])[1] || '') || yazar.oku('fk_davet') || '';
  const eski = { ad: $('#gAd')?.value ?? '', kod: $('#gKod')?.value ?? kod };
  icerik.innerHTML = `<section class="giris"><div><h1>Film Kulübü</h1>
    <ul class="koltuklar" aria-hidden="true">${[1, 1, 0, 1, 0, 1, 1].map(x => `<li class="koltuk ${x ? 'dolu' : ''}"></li>`).join('')}</ul>
    <form data-form="giris">
      <label for="gKod">Davet kodu</label><input id="gKod" required autocapitalize="characters" autocomplete="off" value="${esc(eski.kod)}">
      <label for="gAd">Adın</label><input id="gAd" required maxlength="24" autocomplete="nickname" value="${esc(eski.ad)}">
      <label for="gPin">4 haneli PIN <small>(kendin belirle; başka telefondan girerken aynısını yaz)</small></label>
      <input id="gPin" required type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off">
      ${hata ? `<p class="hata" role="alert">${esc(hata)}</p>` : ''}
      <button class="d">Kulübe gir</button></form>
    <details><summary>Uygulama gibi ana ekrana ekle</summary>
      <p>iPhone: Safari'de Paylaş düğmesi, sonra Ana Ekrana Ekle. Ana ekrandan ilk açılışta aynı kod, ad ve PIN'le bir kez daha girersin.</p>
      <p style="margin-top:8px">Android: Chrome menüsü, sonra Ana ekrana ekle.</p></details></div></section>`;
}

// ---------- Yönlendirme ve olaylar ----------

const SAYFALAR = { hafta: haftaCiz, adaylar: adaylarCiz, oner: onerCiz, izlenenler: izlenenlerCiz };
const sayfa = () => SAYFALAR[location.hash.slice(1)] ? location.hash.slice(1) : 'hafta';
let sonSayfa = '';

function ciz() {
  if (!D) return;
  const s = sayfa();
  $('#ust').hidden = $('#alt').hidden = false;
  $('#kulupAdi').textContent = document.title = D.kulup.ad;
  $('#profilDugme').textContent = basHarf(D.ben.ad);
  for (const a of document.querySelectorAll('#alt a')) a.hash === '#' + s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  // Yazarken arama kutusu yeniden çizilmesin
  if (s === 'oner' && s === sonSayfa && document.activeElement?.id === 'ara') { $('#sonuclar').innerHTML = sonucCiz(); return; }
  const odak = document.activeElement?.dataset;
  const anahtar = icerik.contains(document.activeElement) && odak?.id ? `[data-is="${odak.is}"][data-id="${odak.id}"]` : '';
  icerik.innerHTML = SAYFALAR[s]();
  if (s !== sonSayfa) { scrollTo(0, 0); sonSayfa = s; }
  else if (anahtar) icerik.querySelector(anahtar)?.focus({ preventScroll: true });
}

const ISLER = {
  kapat: () => pencere.close(),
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
    profilAc();
    bildir({ pin_sifirla: 'PIN sıfırlandı. İlk girişte yazacağı PIN yenisi olacak.', uye_cikar: 'Üye çıkarıldı.', davet_yenile: 'Davet kodu yenilendi.' }[i]);
  })),
  async davet() {
    const url = davetLinki(), text = `${D.kulup.ad} seni bekliyor. Film öner, oyla, puanla:`;
    if (navigator.share) { try { await navigator.share({ title: D.kulup.ad, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text} ${url}`); bildir('Davet linki kopyalandı.'); } catch { bildir(url); }
  },
  cikis: d => onayla(d, d.dataset.onay, async () => {
    const t = token; oturumuKapat();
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
    profilAc(); bildir('Ayarlar kaydedildi.');
  }
};

document.addEventListener('click', e => {
  if (e.target === pencere) return pencere.close();
  const d = e.target.closest('[data-is]');
  if (d) ISLER[d.dataset.is]?.(d);
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target; dugmeyle(f.querySelector('.d:not([type=button])'), () => FORMLAR[f.dataset.form](f));
});
document.addEventListener('input', e => { if (e.target.id === 'ara') ara(e.target.value); });
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
$('#profilDugme').addEventListener('click', profilAc);
addEventListener('hashchange', () => { if (D) ciz(); else if (!token) girisCiz(); });

const sessizYenile = () => { if (!document.hidden) yenile().catch(() => {}); };
document.addEventListener('visibilitychange', sessizYenile);
setInterval(sessizYenile, 60000);
setInterval(() => { if (D) for (const k of document.querySelectorAll('[data-kalan]')) k.textContent = kalanYazi(); }, 20000);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

async function basla() {
  if (!window.AYAR?.supabaseAdresi || !AYAR.supabaseAnahtari) {
    icerik.innerHTML = '<p class="bekle">Kurulum tamamlanmadı: ayar.js dosyasına Supabase adresini ve anahtarını yazın.</p>'; return;
  }
  if (!token) return girisCiz();
  try { await yenile(); }
  catch (e) {
    if (!token) return;
    icerik.innerHTML = `<p class="bekle">${esc(e.message)}</p><p style="padding:20px;max-width:300px;margin:auto"><button class="d" id="tekrar">Yeniden dene</button></p>`;
    $('#tekrar').onclick = basla;
  }
}
basla();
}
