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

## 3. İlk giriş

İlk giren kişi yönetici olur, bu yüzden linki paylaşmadan önce kendiniz girin. Sonra profil simgesinden "Davet linkini paylaş" düğmesini kullanın.

## Bilinmesi gerekenler

- Depo herkese açıktır ama davet kodu depoda yer almaz. Veritabanı tabloları dışarıya kapalıdır; kodu olmayan kimse kulübü göremez.
- Supabase ücretsiz projeyi bir hafta kullanılmazsa duraklatır. `.github/workflows/canli-tut.yml` her gün küçük bir istek atarak bunu önler. GitHub, 60 gün değişiklik yapılmayan depolarda bu işi durdurabilir; önceden e-posta gönderir, Actions sayfasından yeniden açılır.
- Üye PIN'ini unutursa yönetici profil ekranından sıfırlar; üye ilk girişinde yeni PIN'ini belirler.
- `kurulum.sql` yeniden çalıştırılırsa veri silinmez.
