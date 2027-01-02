// Film Kulübü bildirim göndericisi (Supabase Edge Function, adı: bildirim)
// Bildirim için istekten hiçbir bilgi almaz; bekleyenleri veritabanından çeker, bu yüzden adresi bilen biri
// çağırsa da bir şey elde edemez ya da gönderemez. "Verify JWT" kapalı olmalıdır.
// İkinci işi: üyenin yapıştırdığı kitap linkinin adını, yazarını ve kapağını okur (aşağıda "Kitap linki").
// Üçüncü işi: kataloglarda çıkmayan kitabı Firecrawl ile arar (aşağıda "Geniş arama"). Anahtarı FIRECRAWL_KEY gizli ayarındadır.
import postgres from 'npm:postgres@3.4.7';

const KONU = 'https://isabulbul.github.io/filmkulup/';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false, idle_timeout: 20 });
const kod = new TextEncoder();

const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const coz = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const birlestir = (...p: Uint8Array[]) => {
  const s = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { s.set(x, i); i += x.length; }
  return s;
};

async function anahtarlar(): Promise<{ acik: string; gizli: JsonWebKey }> {
  const oku = () => sql`select acik, gizli from kulup.anahtarlar`;
  let [k] = await oku();
  if (!k) {
    const c = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const acik = b64(await crypto.subtle.exportKey('raw', c.publicKey));
    const gizli = await crypto.subtle.exportKey('jwk', c.privateKey);
    await sql`insert into kulup.anahtarlar (acik, gizli) values (${acik}, ${sql.json(gizli as never)}) on conflict do nothing`;
    [k] = await oku();
  }
  return k as never;
}

// Gönderenin kimliği (RFC 8292)
async function imza(adres: string, k: { acik: string; gizli: JsonWebKey }) {
  const { kty, crv, x, y, d } = k.gizli;
  const a = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const govde = b64(kod.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' +
    b64(kod.encode(JSON.stringify({ aud: new URL(adres).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: KONU })));
  const s = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, a, kod.encode(govde));
  return `vapid t=${govde}.${b64(s)}, k=${k.acik}`;
}

async function hkdf(tuz: Uint8Array, girdi: Uint8Array, bilgi: Uint8Array, n: number) {
  const a = await crypto.subtle.importKey('raw', girdi as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: tuz as BufferSource, info: bilgi as BufferSource }, a, n * 8));
}

// İçerik yalnızca alıcı telefonda çözülür (RFC 8291)
async function sifrele(metin: string, p256dh: string, auth: string) {
  const alici = coz(p256dh);
  const c = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const gonderen = new Uint8Array(await crypto.subtle.exportKey('raw', c.publicKey));
  const aliciAnahtar = await crypto.subtle.importKey('raw', alici, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: aliciAnahtar }, c.privateKey, 256));
  const ana = await hkdf(coz(auth), ortak, birlestir(kod.encode('WebPush: info\0'), alici, gonderen), 32);
  const tuz = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(tuz, ana, kod.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(tuz, ana, kod.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sifreli = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce }, aes, birlestir(kod.encode(metin), new Uint8Array([2]))));
  return birlestir(tuz, new Uint8Array([0, 0, 16, 0, gonderen.length]), gonderen, sifreli);
}

type Is = { id: string; adres: string; p256dh: string; auth: string; veri: { tur: string } };

async function gonder(is: Is, k: { acik: string; gizli: JsonWebKey }) {
  try {
    const y = await fetch(is.adres, {
      method: 'POST',
      headers: {
        Authorization: await imza(is.adres, k), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: is.veri.tur === 'hatirlatma' ? '10800' : '86400', Urgency: 'high',
      },
      body: await sifrele(JSON.stringify(is.veri), is.p256dh, is.auth),
      signal: AbortSignal.timeout(10000),
    });
    // Uygulama silinmiş ya da izin kaldırılmış
    if (y.status === 404 || y.status === 410) await sql`delete from kulup.aboneler where id = ${is.id}`;
    if (!y.ok) console.error('gönderilemedi', new URL(is.adres).host, y.status, (await y.text()).slice(0, 200));
    else await y.body?.cancel();
    return y.ok;
  } catch (e) {
    console.error('gönderilemedi', new URL(is.adres).host, String(e));
    return false;
  }
}

// ---------- Kitap linki ----------
// Yalnızca giriş yapmış üyeye ve yalnızca bu sitelere çalışır; başka adrese istek atmaz.

const SITELER = /^(www\.)?(1000kitap|goodreads|idefix)\.com$/;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const siteMi = (u: URL) => u.protocol === 'https:' && !u.port && !u.username && SITELER.test(u.hostname);

const HTML: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const metin = (s: unknown) => String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (t, k) => k[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(k.replace(/^#x?/i, ''), /^#x/i.test(k) ? 16 : 10) || 32)) : HTML[k.toLowerCase()] ?? t)
  .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

async function sayfaOku(link: string): Promise<{ html: string; adres: string }> {
  let u = new URL(link);
  for (let i = 0; i < 5; i++) {
    if (!siteMi(u)) throw new Error('site');
    const y = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FilmKulubu/1.0; +' + KONU + ')', Accept: 'text/html', 'Accept-Language': 'tr' } });
    const yon = y.headers.get('location');
    if (y.status >= 300 && y.status < 400 && yon) { await y.body?.cancel(); u = new URL(yon, u); continue; }
    if (!y.ok || !y.body) { await y.body?.cancel(); throw new Error('yanıt ' + y.status); }
    const p: Uint8Array[] = []; let n = 0;
    for await (const x of y.body) { p.push(x); n += x.length; if (n > 1_500_000) break; }
    return { html: new TextDecoder().decode(birlestir(...p)), adres: u.origin + u.pathname };
  }
  throw new Error('yönlendirme');
}

function kitapOku(html: string, adres: string) {
  // deno-lint-ignore no-explicit-any
  let k: any = null;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { for (const x of [JSON.parse(m[1])].flat().flatMap((o) => o?.['@graph'] ?? [o])) if ([x?.['@type']].flat().includes('Book')) k ??= x; } catch { /* bozuk blok atlanır */ }
  }
  const meta = (ad: string) => {
    // Tırnak içindeki ">" etiketi bitirmez; aynı etikette hem name hem property olabilir
    for (const [tag] of html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
      const oz = [...tag.matchAll(/\s(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]);
      const val = oz.find(([a]) => a === 'content');
      if (val && oz.some(([a, v]) => a !== 'content' && v.toLowerCase() === ad.toLowerCase())) return metin(val[1]);
    }
    return '';
  };
  const goodreads = adres.includes('goodreads.com'), binKitap = adres.includes('1000kitap.com');
  if (!k && !(binKitap && meta('og:type') === 'book')) return null;
  const [bAd, bYazar] = binKitap ? meta('og:title').replace(/\s*-\s*1000Kitap$/i, '').split(/\s+-\s+(?=[^-]+$)/) : [];
  const yazar = [k?.author].flat().map((a) => metin(typeof a === 'string' ? a : a?.name)).filter(Boolean).slice(0, 3).join(', ') || bYazar || '';
  // Goodreads ve idefix açıklamayı kısaltılmış ya da reklam metni olarak verir
  const uzun = goodreads ? metin(html.match(/data-testid="description"[\s\S]*?<span class="Formatted">([\s\S]*?)<\/span>/)?.[1]) : binKitap ? metin(k?.description) || meta('og:description') : '';
  const resim = [k?.image].flat()[0];
  const isbn = String(k?.isbn || k?.gtin13 || meta('book:isbn')).replace(/[^0-9X]/g, '');
  return {
    ad: (metin(k?.name) || bAd || meta('og:title')).slice(0, 200), yazar: yazar.slice(0, 200), kapak: metin(typeof resim === 'string' ? resim : resim?.url) || meta('og:image'),
    sayfa: String(k?.numberOfPages ?? '').match(/\d+/)?.[0] ?? '', yayinevi: metin(k?.publisher?.name ?? k?.publisher).slice(0, 120),
    yil: String(k?.datePublished ?? '').match(/\d{4}/)?.[0] ?? '', isbn, ozet: uzun.slice(0, 2000), link: adres,
  };
}

const yanit = (v: unknown) => Response.json(v, { headers: CORS });
// Yalnızca veritabanı oturumu tanımadığını söylerse üye değildir; bağlantı hatası oturumu kapattırmasın diye yukarı atılır
const uyeMi = async (token: unknown) => {
  try { await sql`select id from kulup.uye_bul(${String(token ?? '')})`; return true; } catch (e) {
    if (String((e as Error)?.message).includes('OTURUM_YOK')) return false;
    throw e;
  }
};
const OTURUM = { hata: 'Oturumun kapanmış, yeniden giriş yap.', kod: 'OTURUM_YOK' };

async function linkIsi(b: { link: string; token: string }) {
  if (!await uyeMi(b.token)) return yanit(OTURUM);
  let u: URL;
  try { u = new URL(String(b.link).trim()); if (u.protocol === 'http:') u.protocol = 'https:'; if (!siteMi(u)) throw 0; } catch {
    return yanit({ hata: 'Bu link okunamıyor. 1000Kitap, Goodreads ya da idefix linki yapıştır.' });
  }
  try {
    const { html, adres } = await sayfaOku(u.href);
    const kitap = kitapOku(html, adres);
    return yanit(kitap?.ad ? { kitap } : { hata: 'Bu sayfa bir kitap sayfası değil. Kitabın kendi sayfasının linkini yapıştır.' });
  } catch (e) {
    console.error('link okunamadı', u.host, String(e));
    return yanit({ hata: 'Site yanıt vermedi. Başka bir siteden link dene ya da kitabı elle ekle.' });
  }
}

// ---------- Geniş arama ----------
// Goodreads ve 1000Kitap birlikte aranır; ikisinde de varsa kitabın linki Goodreads olur, kapağı ve açıklaması
// 1000Kitap sayfasından tamamlanır. Goodreads'in yalnızca arama sonucundaki ad ve yazar kullanılır, sayfası açılmaz.

const sade = (s: unknown) => String(s ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const BAGLAC = new Set(['bir', 've', 'ile', 'the', 'of', 'and', 'da', 'de', 'cilt']);
// Aranan sözcüklerin ne kadarı geçiyor (0-1); bağlaçlar sayılmaz
const uyum = (q: string, s: string) => {
  const m = sade(s), hepsi = sade(q).split(' ').filter((x) => x.length > 1), k = hepsi.some((x) => !BAGLAC.has(x)) ? hepsi.filter((x) => !BAGLAC.has(x)) : hepsi;
  return k.length ? k.filter((x) => m.includes(x)).length / k.length : 0;
};
const ESIK = 0.66;   // yazım yanlışına pay bırakır, ilgisiz kitabı eler
type Bulunan = { url?: string; title?: string };
type Kitap = NonNullable<ReturnType<typeof kitapOku>>;
const bulunanlar = new Map<string, Kitap[]>();   // aynı arama yeniden kredi harcamasın

async function firecrawl(query: string, includeDomains?: string[]): Promise<Bulunan[]> {
  const anahtar = Deno.env.get('FIRECRAWL_KEY')?.trim();
  const y = await fetch('https://api.firecrawl.dev/v2/search', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(anahtar ? { Authorization: `Bearer ${anahtar}` } : {}) },
    body: JSON.stringify({ query, limit: 10, country: 'TR', includeDomains }),
  });
  if (!y.ok) throw new Error(`firecrawl ${y.status}${anahtar ? '' : ' (anahtarsız)'} ${(await y.text()).slice(0, 200)}`);
  return (await y.json())?.data?.web ?? [];
}

async function goodreadsAra(q: string) {
  const l = new Map<string, Kitap>();
  for (const { url = '', title = '' } of await firecrawl(`${q} site:goodreads.com/book/show`)) {
    const no = url.match(/^https:\/\/(?:www\.)?goodreads\.com\/(?:\w\w\/)?book\/show\/(\d+)/)?.[1];
    const [, ad, yazar] = no ? metin(title).match(/^(.+?) by ([^|]+?)\s*(?:\||$)/) ?? [] : [];
    if (!ad || uyum(q, `${ad} ${yazar}`) < ESIK || l.has(sade(ad + yazar))) continue;
    l.set(sade(ad + yazar), { ad: ad.slice(0, 200), yazar: yazar.slice(0, 200), kapak: '', sayfa: '', yayinevi: '', yil: '', isbn: '', ozet: '', link: `https://www.goodreads.com/book/show/${no}` });
  }
  return [...l.values()].slice(0, 5);
}

async function binKitapAra(q: string, sayi = 5) {
  const l = new Map<string, { adres: string; p: number }>();
  // Tek site verilince servis bazı kitapları atlıyor; bu yüzden iki site birlikte sorulur
  for (const { url = '', title = '' } of await firecrawl(`${q} kitap`, ['1000kitap.com', 'goodreads.com'])) {
    const k = url.match(/^https:\/\/(?:\w+\.)?1000kitap\.com\/kitap\/([\w%-]+--(\d+))/);
    // Başlıkta yazar yazmayabilir; burada yalnızca hiç ilgisi olmayan elenir, asıl denetim sayfa okununca yapılır
    const p = k ? uyum(q, `${k[1]} ${title}`) : 0;
    if (k && p >= 0.3 && !l.has(k[2])) l.set(k[2], { adres: `https://1000kitap.com/kitap/${k[1]}`, p });
  }
  const okunan = await Promise.allSettled([...l.values()].sort((a, b) => b.p - a.p).slice(0, sayi).map(async (x) => { const { html, adres } = await sayfaOku(x.adres); return kitapOku(html, adres); }));
  for (const x of okunan) if (x.status === 'rejected') console.error('geniş arama, sayfa okunamadı', String(x.reason));
  if (okunan.length && okunan.every((x) => x.status === 'rejected')) throw new Error('1000Kitap sayfaları okunamadı');
  return okunan.flatMap((x) => x.status === 'fulfilled' && x.value?.ad && uyum(q, `${x.value.ad} ${x.value.yazar} ${x.value.link}`) >= ESIK ? [x.value] : []);
}

// Birinde alt başlık yazılmış, birinde yazarlardan yalnızca biri verilmiş olabilir
const ayniMi = (a: Kitap, b: Kitap) => {
  const [x, y] = [sade(a.ad), sade(b.ad)], soyadlar = (s: string) => s.split(',').map((z) => sade(z).split(' ').pop() ?? '');
  return (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')) && soyadlar(a.yazar).some((z) => z && soyadlar(b.yazar).includes(z));
};

// Kredi harcayan her arama üyenin hakkından düşer (kurulum.sql, arama_say)
const hakVar = async (token: unknown, tur: string) => (await sql`select kulup.arama_say(${String(token ?? '')}, ${tur}) as var`)[0].var as boolean;

// Bulunan kitaplar; iki kaynak da yanıt vermediyse null, hak dolduysa 'sinir'
async function genisBul(ara: string, hak: () => Promise<boolean> = () => Promise.resolve(true)): Promise<Kitap[] | null | 'sinir'> {
  const q = ara.replace(/\s+/g, ' ').replace(/\b(site|inurl|intitle):/gi, '').trim().slice(0, 120), a = sade(q);
  if (a.length < 2) return [];
  const onceki = bulunanlar.get(a);
  if (onceki) return onceki;
  if (!await hak()) return 'sinir';
  const [g, k] = await Promise.allSettled([goodreadsAra(q), binKitapAra(q)]);
  for (const x of [g, k]) if (x.status === 'rejected') console.error('geniş arama', String(x.reason));
  if (g.status === 'rejected' && k.status === 'rejected') return null;
  // Aynı kitabın öteki baskıları tek sonuçta toplanır
  const kalan = (k.status === 'fulfilled' ? k.value : []).filter((x, i, l) => l.findIndex((y) => sade(y.ad) === sade(x.ad) && ayniMi(x, y)) === i);
  const good = (g.status === 'fulfilled' ? g.value : []).map((x) => {
    const n = kalan.findIndex((y) => ayniMi(x, y));
    return n < 0 ? x : { ...kalan.splice(n, 1)[0], link: x.link };
  });
  // Tam uyan varsa yarım uyanlar gösterilmez; sıralamada Goodreads öndedir
  const hepsi = [...good, ...kalan].map((x) => ({ x, p: uyum(q, `${x.ad} ${x.yazar}`) })), tam = hepsi.some((x) => x.p === 1);
  const sonuc = hepsi.filter((x) => !tam || x.p === 1).map((x) => x.x).slice(0, 8);
  if (g.status === 'fulfilled' && k.status === 'fulfilled') { if (bulunanlar.size > 300) bulunanlar.clear(); bulunanlar.set(a, sonuc); }
  return sonuc;
}

async function genisIsi(b: { ara: string; token: string }) {
  if (!await uyeMi(b.token)) return yanit(OTURUM);
  const kitaplar = await genisBul(String(b.ara), () => hakVar(b.token, 'genis'));
  if (kitaplar === 'sinir') return yanit({ hata: 'Geniş arama hakkın şimdilik doldu, yarın yeniden dene.', kod: 'SINIR' });
  return yanit(kitaplar ? { kitaplar } : { hata: 'Geniş arama şu an yanıt vermiyor.' });
}

// Ciltli eserlerde başka cildin kapağı alınmasın diye ad, cilt numarasından ayrılır ("Cilt 1", "1. Cilt", "Tarihi 1", "Tarihi 1 - Antik Felsefe"). Başta duran sayı addandır ("12 Öfkeli Adam")
function ciltAyir(ad: string) {
  const a = sade(ad), m = a.match(/\bcilt (\d{1,2})\b|\b(\d{1,2}) cilt\b/) ?? a.match(/(?<=\S )(\d{1,2})\b/), takim = /\b(takim|set|butun ciltler)\b/.test(a);
  return { no: takim ? 'takim' : m ? String(+(m[1] ?? m[2])) : '', ad: (m ? a.slice(0, m.index) + ' ' + a.slice(m.index! + m[0].length) : a).replace(/\b(cilt|takim|set|kutulu)\b/g, ' ').replace(/\s+/g, ' ').trim() };
}
// Aynı yazarın aynı kitabı; ISBN'i tutan, sonra adı ve cildi tam uyan, cilt yazılmamışsa 1. cilt, o da yoksa takım (takım görselleri çoğu kez kutu ya da sırt fotoğrafıdır)
function kitapSec(f: { ad: string; isbn?: string }, soyad: string, kitaplar: Kitap[], uygun: (k: Kitap) => boolean) {
  const h = ciltAyir(f.ad);
  const l = kitaplar.filter((k) => uygun(k) && sade(k.yazar).split(' ').includes(soyad)).map((k) => ({ k, ...ciltAyir(k.ad) }))
    .filter((x) => x.ad === h.ad || x.ad.startsWith(h.ad + ' ') || h.ad.startsWith(x.ad + ' '));
  const sira = h.no ? [h.no] : ['', '1', 'takim'];
  return (l.find((x) => f.isbn && x.k.isbn === f.isbn) ?? sira.flatMap((n) => [l.find((x) => x.no === n && x.ad === h.ad), l.find((x) => x.no === n)]).find(Boolean))?.k;
}
const kapakli = (k: Kitap) => /^https:\/\/(?:[a-z0-9-]+\.)?1k-cdn\.com\/[^\s"'<>()\\]+$/.test(k.kapak);
const turkce = (s: string) => /[ğışİŞĞ]/.test(s) || / (ve|bir|için) /.test(s);
const ozetli = (k: Kitap) => k.ozet.length > 30 && turkce(k.ozet);

// Kitabın eksik kapağı ve açıklaması. Kitap üyenin kulübünde önerilmişse ad ve yazar kayıttan alınır, bulunanlar kayda
// da yazılır; böylece bir kez aranır ve herkeste görünür. Kayıtta olan değişmez; yalnızca Türkçe olmayan açıklamanın
// yerini Türkçesi alır.
async function kapakIsi(b: { kapak: { id?: string; ad?: string; yazar?: string; isbn?: string }; token: string }) {
  if (!await uyeMi(b.token)) return yanit(OTURUM);
  const id = String(b.kapak.id ?? '');
  const [kayit] = await sql`select f.bilgi from kulup.filmler f where f.imdb_id = ${id} and f.imdb_id !~ '^tt'
    and exists (select 1 from kulup.oneriler o where o.imdb_id = f.imdb_id and o.kulup = (select u.kulup from kulup.uye_bul(${String(b.token)}) u))`;
  const f = kayit?.bilgi ?? b.kapak;
  const eski = String(f.ozet ?? '');
  let kapak = String(f.kapak ?? ''), ozet = turkce(eski) ? eski : '';
  if (kapak && ozet) return yanit({ kapak, ozet });
  const ad = sade(f.ad), yazar = String(f.yazar ?? '').split(',')[0].trim(), soyad = sade(yazar).split(' ').pop();
  if (ad.length < 2 || !soyad) return yanit({ kapak, ozet: eski });
  if (!await hakVar(b.token, 'kapak')) return yanit({ hata: 'Arama hakkı şimdilik doldu.', kod: 'SINIR' });
  // Goodreads'ten kapak alınmadığı için yalnızca 1000Kitap aranır
  const bul = (ek = '') => binKitapAra(`${String(f.ad).slice(0, 80)}${ek} ${yazar.slice(0, 40)}`, 8);
  const tamamla = (l: Kitap[]) => {
    kapak ||= kitapSec(f, soyad, l, kapakli)?.kapak ?? '';
    ozet ||= kitapSec(f, soyad, l, ozetli)?.ozet ?? '';
  };
  try {
    const kitaplar = await bul();
    tamamla(kitaplar);
    // Yalnızca başka ciltler çıktıysa bir kez de ilk cilt aranır
    if (!(kapak && ozet) && !ciltAyir(f.ad).no && kitaplar.some((k) => ciltAyir(k.ad).no && sade(k.yazar).split(' ').includes(soyad))) tamamla(await bul(' Cilt 1').catch(() => []));
  } catch (e) {
    console.error('kapak', String(e));
    return yanit({ hata: 'Geniş arama şu an yanıt vermiyor.' });
  }
  if (kayit) await sql`update kulup.filmler set bilgi = jsonb_strip_nulls(jsonb_build_object('kapak', nullif(${kapak}::text, ''))) || bilgi || jsonb_strip_nulls(jsonb_build_object('ozet', nullif(${ozet}::text, ''))) where imdb_id = ${id}`;
  return yanit({ kapak, ozet: ozet || eski });
}

Deno.serve(async (istek) => {
  if (istek.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (istek.method === 'POST') {
    const b = await istek.json().catch(() => null);
    if (b?.link || b?.ara || b?.kapak) {
      try {
        if (b.link) return await linkIsi(b);
        if (b.ara) return await genisIsi(b);
        if (b.kapak) return await kapakIsi(b);
      } catch (e) {
        console.error('iş hatası', String(e));
        return yanit({ hata: 'Sunucu şu an yanıt vermiyor. Biraz sonra yeniden dene.' });
      }
    }
  }
  try {
    const k = await anahtarlar();
    let giden = 0, toplam = 0;
    for (let tur = 0; tur < 3; tur++) {
      const [{ isler }] = await sql`select kulup.bildirim_al() as isler`;
      toplam += isler.length;
      for (let i = 0; i < isler.length; i += 20) {
        giden += (await Promise.all(isler.slice(i, i + 20).map((x: Is) => gonder(x, k)))).filter(Boolean).length;
      }
      // Sohbeti açık görünen telefonlar kısa süre bekletilir, sonra yeniden bakılır
      const [{ n }] = await sql`select count(*)::int as n from kulup.bildirimler where sonra > now()`;
      if (!n) break;
      await new Promise((r) => setTimeout(r, 8500));
    }
    return Response.json({ tamam: true, giden, toplam });
  } catch (e) {
    console.error(e);
    return Response.json({ tamam: false }, { status: 500 });
  }
});
