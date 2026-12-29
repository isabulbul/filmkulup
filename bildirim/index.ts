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
  const meta = (ad: string) => metin(html.match(new RegExp(`<meta[^>]*(?:property|name)="${ad}"[^>]*content="([^"]*)"`, 'i'))?.[1]);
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
const uyeMi = async (token: unknown) => { try { await sql`select id from kulup.uye_bul(${String(token ?? '')})`; return true; } catch { return false; } };
const OTURUM = { hata: 'Oturumun kapanmış, yeniden giriş yap.' };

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
// Arama servisi yalnızca 1000Kitap ve Goodreads sayfalarını döndürür. Bilgiler 1000Kitap sayfasından okunur;
// kitap orada yoksa Goodreads'in arama sonucundaki ad ve yazar kullanılır, Goodreads sayfası açılmaz.

const sade = (s: unknown) => String(s ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const BAGLAC = new Set(['bir', 've', 'ile', 'the', 'of', 'and', 'da', 'de']);
// Aranan sözcüklerin en az üçte ikisi geçmelidir; yazım yanlışına pay bırakır, ilgisiz kitabı eler
const uyar = (q: string, s: string) => {
  const m = sade(s), hepsi = sade(q).split(' ').filter((x) => x.length > 1), k = hepsi.some((x) => !BAGLAC.has(x)) ? hepsi.filter((x) => !BAGLAC.has(x)) : hepsi;
  return k.length > 0 && k.filter((x) => m.includes(x)).length / k.length >= 0.66;
};
type Bulunan = { url?: string; title?: string };
type Kitap = NonNullable<ReturnType<typeof kitapOku>>;
const bulunanlar = new Map<string, Kitap[]>();   // aynı arama yeniden kredi harcamasın

async function firecrawl(q: string): Promise<Bulunan[]> {
  const anahtar = Deno.env.get('FIRECRAWL_KEY')?.trim();
  const y = await fetch('https://api.firecrawl.dev/v2/search', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(anahtar ? { Authorization: `Bearer ${anahtar}` } : {}) },
    body: JSON.stringify({ query: `${q} kitap`, limit: 10, country: 'TR', includeDomains: ['1000kitap.com', 'goodreads.com'] }),
  });
  if (!y.ok) throw new Error(`firecrawl ${y.status}${anahtar ? '' : ' (anahtarsız)'} ${(await y.text()).slice(0, 200)}`);
  return (await y.json())?.data?.web ?? [];
}

async function genisIsi(b: { ara: string; token: string }) {
  if (!await uyeMi(b.token)) return yanit(OTURUM);
  const q = String(b.ara).replace(/\s+/g, ' ').trim().slice(0, 120), a = sade(q);
  if (a.length < 2) return yanit({ kitaplar: [] });
  const onceki = bulunanlar.get(a);
  if (onceki) return yanit({ kitaplar: onceki });
  try {
    const bin = new Map<string, string>(), good = new Map<string, Kitap>();
    for (const { url = '', title = '' } of await firecrawl(q)) {
      const k = url.match(/^https:\/\/(?:\w+\.)?1000kitap\.com\/kitap\/([\w%-]+--(\d+))/), g = url.match(/^https:\/\/(?:www\.)?goodreads\.com\/(?:\w\w\/)?book\/show\/(\d+)/);
      if (k && uyar(q, `${k[1]} ${title}`) && !bin.has(k[2])) bin.set(k[2], `https://1000kitap.com/kitap/${k[1]}`);
      const [, ad, yazar] = g ? metin(title).match(/^(.+?) by ([^|]+?)\s*(?:\||$)/) ?? [] : [];
      if (ad && uyar(q, `${ad} ${yazar}`)) good.set(sade(ad), { ad: ad.slice(0, 200), yazar: yazar.slice(0, 200), kapak: '', sayfa: '', yayinevi: '', yil: '', isbn: '', ozet: '', link: `https://www.goodreads.com/book/show/${g![1]}` });
    }
    const okunan = await Promise.allSettled([...bin.values()].slice(0, 5).map(async (l) => { const { html, adres } = await sayfaOku(l); return kitapOku(html, adres); }));
    for (const x of okunan) if (x.status === 'rejected') console.error('geniş arama, sayfa okunamadı', String(x.reason));
    const kitaplar = okunan.flatMap((x) => x.status === 'fulfilled' && x.value?.ad && uyar(q, `${x.value.ad} ${x.value.yazar} ${x.value.link}`) ? [x.value] : []);
    const sonuc = kitaplar.length ? kitaplar : [...good.values()].slice(0, 5);
    if (sonuc.length || !bin.size) { if (bulunanlar.size > 300) bulunanlar.clear(); bulunanlar.set(a, sonuc); }
    return yanit({ kitaplar: sonuc });
  } catch (e) {
    console.error('geniş arama', String(e));
    return yanit({ hata: 'Geniş arama şu an yanıt vermiyor.' });
  }
}

Deno.serve(async (istek) => {
  if (istek.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (istek.method === 'POST') {
    const b = await istek.json().catch(() => null);
    if (b?.link) return await linkIsi(b);
    if (b?.ara) return await genisIsi(b);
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
