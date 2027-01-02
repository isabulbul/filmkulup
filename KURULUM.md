# Film Kulübü kurulumu

Bir kez yapılır, yaklaşık 10 dakika sürer. İki ücretsiz hesap gerekir: Supabase (veritabanı) ve GitHub (yayın).

## 1. Veritabanı

1. supabase.com üzerinde yeni proje açın. Bölge olarak Frankfurt uygundur.
2. SQL Editor'ü açın, `kurulum.sql` dosyasının tamamını yapıştırıp Run'a basın.
3. Sonuçta çıkan davet kodunu not edin. Uygulamaya girince profil ekranında da görünür.
4. Project Settings > API Keys sayfasından Publishable key'i, proje sayfasından da Project URL'yi kopyalayın.

## 2. Yayın

1. `ayar.js` dosyasına bu iki değeri yazın. Secret ya da service_role anahtarını yazmayın.
2. GitHub'da `filmkulup` adlı herkese açık bir depo oluşturup bu klasördeki her şeyi yükleyin (`.github` klasörü dahil).
3. Depoda Settings > Pages > Deploy from a branch > main / (root) seçin.
4. Birkaç dakika sonra uygulama `https://KULLANICI.github.io/filmkulup/` adresinde açılır.

## 3. Bildirimler

1. Supabase'de Edge Functions > Deploy a new function > Via Editor yolunu açın. İşlevin adını `bildirim` yapın.
2. Editördeki örneği silip `bildirim/index.ts` dosyasının tamamını yapıştırın ve Deploy'a basın.
3. İşlevin Settings bölümünde "Verify JWT" seçeneğini kapatıp kaydedin. Bildirim için istekten bilgi alınmaz; kitap arama ve link okuma ise yalnızca giriş yapmış üyeye çalışır. Bu yüzden kapalı olması güvenlik sorunu yaratmaz.
4. `kurulum.sql` sonucundaki "Zamanlayıcı" sütununda "kuruldu" yazmalıdır. En geç beş dakika sonra uygulamada "Bildirimleri aç" kartı görünür.

Başka bir Supabase projesi kullanıyorsanız `kurulum.sql` içindeki `islev_adresi` değerini kendi proje adresinizle değiştirin.

## 4. İlk giriş

İlk giren kişi yönetici olur, bu yüzden linki paylaşmadan önce kendiniz girin. Sonra profil simgesinden "Davet linkini paylaş" düğmesini kullanın.

## Bilinmesi gerekenler

- Depo herkese açıktır ama davet kodu depoda yer almaz. Veritabanı tabloları dışarıya kapalıdır; kodu olmayan kimse kulübü göremez.
- Supabase ücretsiz projeyi bir hafta kullanılmazsa duraklatır. `.github/workflows/canli-tut.yml` her gün küçük bir istek atarak bunu önler. GitHub, 60 gün değişiklik yapılmayan depolarda bu işi durdurabilir; önceden e-posta gönderir, Actions sayfasından yeniden açılır.
- Üye PIN'ini unutursa yönetici profil ekranından sıfırlar; üye ilk girişinde yeni PIN'ini belirler.
- Kodda değişiklik yayınlamadan önce `./surum.sh` çalıştırın; açık uygulamalar yeni sürümü buradan anlar.
- iPhone'da bildirim, yalnızca ana ekrana eklenen uygulamada ve iOS 16.4 veya üstünde çalışır.
- `kurulum.sql` yeniden çalıştırılırsa veri silinmez.

## Kitap kulübü

Aynı uygulamada ikinci bir kulüp olarak çalışır; üyeleri, davet kodu, yöneticileri ve kuralları ayrıdır. Film kulübünün kurucusu profilindeki **Kitap kulübünü aç** düğmesiyle açar, sonra davet linkini kitap tarafındaki profilinden paylaşır.

- Arama: Open Library ve Google Kitaplar (`kitap.js`), anahtar gerekmez.
- Linkle ekleme: 1000Kitap, Goodreads ve idefix sayfalarını `bildirim` işlevi okur. Bu yüzden `bildirim/index.ts` değiştiğinde Supabase'deki işlev de güncellenmelidir.
- Geniş arama: kataloglarda çıkmayan kitabı aynı işlev [Firecrawl](https://firecrawl.dev) ile Goodreads ve 1000Kitap'ta arar; ikisinde de varsa link Goodreads'e gider, kapak ve açıklama 1000Kitap'tan gelir. Her geniş arama 4 kredidir. Ortak kotayı bir kişi bitirmesin diye üye başına günde 10, ayda 40 geniş arama yapılabilir; eksik kapak aramaları ayrıca günde 15, ayda 40 ile sınırlıdır (`kurulum.sql`, `arama_say`). Ücretsiz hesaptan alınan anahtar Supabase'de Edge Functions > Secrets bölümüne `FIRECRAWL_KEY` adıyla girilir; bu depoya yazılmaz. Anahtar yoksa hesapsız çalışır ama günlük sınıra takılabilir.
- Elle eklenen kapak fotoğrafları `kulup.kapaklar` tablosunda durur.
