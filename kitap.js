'use strict';
// Kitap kaynakları. Arama Open Library ile Google Kitaplar'dan birlikte yapılır, aynı kitaplar birleştirilir.
// Kaynaklardan biri yanıt vermezse öteki yeterlidir.
window.KITAP = (() => {
  const OL = 'https://openlibrary.org', GOOGLE = 'https://www.google.com/books/feeds/volumes';
  // Open Library bu yazarları Kiril harfleriyle döndürür
  const YAZARLAR = { 'Достоевский': 'Fyodor Dostoyevski', 'Толстой': 'Lev Tolstoy', 'Чехов': 'Anton Çehov', 'Гоголь': 'Nikolay Gogol', 'Тургенев': 'İvan Turgenyev',
    'Булгаков': 'Mihail Bulgakov', 'Горький': 'Maksim Gorki', 'Пушкин': 'Aleksandr Puşkin', 'Лермонтов': 'Mihail Lermontov', 'Гончаров': 'İvan Gonçarov',
    'Солженицын': 'Aleksandr Soljenitsin', 'Пастернак': 'Boris Pasternak', 'Набоков': 'Vladimir Nabokov', 'Стругацкий': 'Arkadi ve Boris Strugatski', 'Замятин': 'Yevgeni Zamyatin' };

  const sade = s => String(s ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const soyad = y => sade(String(y ?? '').split(',')[0]).split(' ').pop();
  const anahtar = (ad, yazar) => `${sade(ad)}|${soyad(yazar)}`;
  const kimlik = async (ad, yazar) => {
    const o = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(anahtar(ad, yazar))));
    return 'k' + [...o.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
  };
  const latin = s => /^[\p{Script=Latin}\p{P}\p{Zs}\p{M}]+$/u.test(s);
  function yazarAdi(adlar, digerleri) {
    let ad = adlar?.[0] || '';
    if (ad && !latin(ad)) ad = YAZARLAR[ad.split(' ').pop()] || digerleri?.find(x => latin(x) && !x.includes(',') && /^\p{Lu}\p{Ll}+ .*\p{Ll}$/u.test(x)) || ad;
    const m = ad.match(/^([^,]+),\s*([^,]+)$/);
    return bicim(m ? `${m[2]} ${m[1]}` : ad);
  }
  // TAMAMI BÜYÜK yazılmış adlar düzeltilir
  const bicim = s => s.length > 3 && s === s.toLocaleUpperCase('tr') && s !== s.toLocaleLowerCase('tr')
    ? s.toLocaleLowerCase('tr').replace(/(^|[\s(-])(\p{L})/gu, (_, a, h) => a + h.toLocaleUpperCase('tr')) : s;
  const temizAd = s => bicim(String(s ?? '').replace(/\s+/g, ' ').replace(/\s*[.:/]+\s*$/, '').trim());
  const bozuk = s => /[\ufffd♯]|ï¿½/.test(s);
  // "Atilgan" ile "Atılgan" arasında Türkçe harfli olan seçilir
  const harfli = (a, b) => { const n = x => (x.match(/[ğüşıöçİĞÜŞÖÇâîû]/g) || []).length * 10 + (x.match(/(^|\s)\p{Lu}/gu) || []).length; return n(b) > n(a) ? b : a; };
  const json = async (adres, sinyal, sure = 9000) => {
    const y = await fetch(adres, { signal: AbortSignal.any ? AbortSignal.any([sinyal, AbortSignal.timeout(sure)].filter(Boolean)) : sinyal });
    if (!y.ok) throw new Error(y.status);
    return y.json();
  };

  async function olAra(q, sinyal) {
    const alan = 'key,title,author_name,author_alternative_name,first_publish_year,cover_i,number_of_pages_median,editions,editions.title,editions.cover_i,editions.isbn,editions.publisher,editions.number_of_pages';
    const { docs = [] } = await json(`${OL}/search.json?limit=20&lang=tr&fields=${alan}&q=${encodeURIComponent(q)}`, sinyal);
    return docs.map(d => {
      const b = d.editions?.docs?.[0] || {}, kapak = b.cover_i || d.cover_i, id = d.key.split('/').pop();
      const isbn = (b.isbn || []).find(x => /^97[89]\d{10}$/.test(x)) || '';
      return { id, ad: temizAd(b.title || d.title), yazar: yazarAdi(d.author_name, d.author_alternative_name), yil: d.first_publish_year > 1900 ? String(d.first_publish_year) : '',
        sayfa: String(b.number_of_pages || d.number_of_pages_median || ''), isbn, yayinevi: b.publisher?.[0] || '', kapak: kapak ? `https://covers.openlibrary.org/b/id/${kapak}-M.jpg` : '' };
    });
  }

  const g1 = (e, k) => (e[k] || []).map(x => x.$t);
  function googleKitap(e) {
    const id = g1(e, 'dc$identifier'), resim = e.link?.find(l => l.rel.endsWith('/thumbnail'));
    return { id: 'g' + id[0], g: id[0], ad: temizAd(e.title?.$t || g1(e, 'dc$title')[0]), yazar: yazarAdi(g1(e, 'dc$creator')), yil: (g1(e, 'dc$date')[0] || '').slice(0, 4),
      sayfa: g1(e, 'dc$format').join(' ').match(/([1-9]\d*) pages/)?.[1] || '', isbn: id.find(x => /^ISBN:97[89]\d{10}$/.test(x))?.slice(5) || '', yayinevi: g1(e, 'dc$publisher')[0] || '',
      kapak: resim ? `https://books.google.com/books/content?id=${id[0]}&printsec=frontcover&img=1&zoom=1` : '', ozet: g1(e, 'dc$description')[0] || '' };
  }
  async function googleAra(q, sinyal, n = 15) {
    const { feed } = await json(`${GOOGLE}?q=${encodeURIComponent(q)}&alt=json&max-results=${n}`, sinyal, 2500);
    // Google içinde geçen metinleri de getirir; adında ya da yazarında aranan sözcükler olmayanlar elenir
    const s = sade(q).split(' ').filter(x => x.length > 1);
    return (feed?.entry || []).map(googleKitap).filter(k => /^[\w-]{6,20}$/.test(k.g) && k.yazar && s.every(x => sade(`${k.ad} ${k.yazar}`).includes(x)));
  }

  const onceki = new Map();
  async function ara(q, sinyal) {
    if (onceki.has(sade(q))) return onceki.get(sade(q));
    const [o, g] = await Promise.allSettled([olAra(q, sinyal), googleAra(q, sinyal)]);
    if (sinyal?.aborted) throw new DOMException('', 'AbortError');
    if (o.status === 'rejected' && g.status === 'rejected') throw new Error('kaynak');
    const hepsi = new Map(), isbnler = new Map();   // kataloglar aynı baskının adını farklı yazabilir; ISBN'i aynıysa tek kitaptır
    for (const k of [...(o.value || []), ...(g.value || [])]) {
      if (!k.ad || !k.yazar || bozuk(k.ad + k.yazar)) continue;
      const ad_ = anahtar(k.ad, k.yazar), a = hepsi.has(ad_) ? ad_ : isbnler.get(k.isbn) || ad_, v = hepsi.get(a);
      if (k.isbn) isbnler.set(k.isbn, a);
      if (!v) { hepsi.set(a, k); continue; }
      // Kapaklı kayıt öne geçer, eksik alanlar ötekinden tamamlanır
      const [iyi, diger] = !v.kapak && k.kapak ? [k, v] : [v, k];
      const b = { ...diger, ...Object.fromEntries(Object.entries(iyi).filter(([, x]) => x)) };
      b.g = iyi.g || diger.g; b.ad = harfli(iyi.ad, diger.ad); b.yazar = harfli(iyi.yazar, diger.yazar); hepsi.set(a, b);
    }
    const hedef = sade(q), s = hedef.split(' ');
    const puan = k => { const a = sade(k.ad); return (a === hedef || `${a} ${sade(k.yazar)}`.startsWith(hedef) && a.length > 2 && hedef.startsWith(a) ? 0 : a.startsWith(hedef) ? 1 : s.every(x => `${a} ${sade(k.yazar)}`.includes(x)) ? 2 : 4) + (k.kapak ? 0 : 1.5); };
    const sonuc = [...hepsi.values()].map((k, i) => ({ k, p: puan(k), i })).sort((a, b) => a.p - b.p || a.i - b.i).slice(0, 24).map(x => x.k);
    if (o.value && g.value) onceki.set(hedef, sonuc);
    return sonuc;
  }

  const turkce = s => /[ğışİŞĞ]/.test(s) || / (ve|bir|için) /.test(s);
  const HTML_VARLIK = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const ozetTemizle = s => String(s?.value ?? s ?? '').split(/\r?\n-{4,}|\(\[source\]/i)[0].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (t, k) => k[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(k.replace(/^#x?/i, ''), /^#x/i.test(k) ? 16 : 10) || 32)) : (Object.hasOwn(HTML_VARLIK, k.toLowerCase()) ? HTML_VARLIK[k.toLowerCase()] : t))
    .replace(/\r/g, '').trim();
  // Seçilen kitabın açıklaması; Türkçesi varsa o
  async function ozetBul(k) {
    if (k.ozet?.length > 400 && turkce(k.ozet)) return k.ozet;
    const google = async () => {
      let id = k.g;
      if (!id) { const a = anahtar(k.ad, k.yazar), l = (await googleAra(`${k.ad} ${k.yazar}`, null, 10)).filter(x => anahtar(x.ad, x.yazar) === a); id = (l.find(x => x.ozet) || l[0])?.g; }
      return id ? g1((await json(`${GOOGLE}/${id}?alt=json`, null, 3500)).entry, 'dc$description')[0] : '';
    };
    const ol = async () => /^OL\d+W$/.test(k.id) ? (await json(`${OL}/works/${k.id}.json`, null, 5000)).description : '';
    const l = (await Promise.allSettled([google(), ol()])).map(x => ozetTemizle(x.value)).filter(x => x.length > 30);
    return (l.find(turkce) || l[0] || '').slice(0, 2000);
  }

  // Telefonla çekilen kapağı küçük bir JPEG'e çevirir
  async function kucult(dosya) {
    const r = await createImageBitmap(dosya, { imageOrientation: 'from-image' });
    const o = Math.min(1, 420 / r.width, 640 / r.height), t = document.createElement('canvas');
    t.width = Math.round(r.width * o); t.height = Math.round(r.height * o);
    const cz = t.getContext('2d'); cz.fillStyle = '#fff'; cz.fillRect(0, 0, t.width, t.height); cz.drawImage(r, 0, 0, t.width, t.height); r.close();
    for (const k of [.8, .65, .5, .35]) { const v = t.toDataURL('image/jpeg', k); if (v.length < 120000) return v; }
    throw new Error('boyut');
  }

  return { ara, ozetBul, turkce, kucult, kimlik, anahtar, sade };
})();
