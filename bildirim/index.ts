// Film Kulübü bildirim göndericisi (Supabase Edge Function, adı: bildirim)
// İstekten hiçbir bilgi almaz; bekleyen bildirimleri veritabanından çeker, bu yüzden adresi bilen biri
// çağırsa da bir şey elde edemez ya da gönderemez. "Verify JWT" kapalı olmalıdır.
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

Deno.serve(async () => {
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
