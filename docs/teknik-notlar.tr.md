# Open Replay teknik notları

Bu dosya değerlerin nasıl okunduğunu ve nasıl sınandığını sürüm sürüm anlatır. Kısa tanıtım [README.tr.md](README.tr.md) içindedir. Eski bölümler yazıldıkları sürümün ekran adlarını kullanır, yeni karşılıkları V14 bölümündedir.

Squad sunucu demoları için bağımsız, çevrimdışı 2B taktik oynatıcı. Kodu MIT lisanslıdır. Hesap, API, oyun kurulumu, veritabanı, paket yöneticisi veya sunucu gerekmez. `assets` klasöründeki harita ve simgeler Offworld Industries'e aittir ve lisansa girmez. Bağımsız bir topluluk çalışmasıdır.

## İzleme

OpenReplay.html dosyasını masaüstü Chrome ile aç. Replay dosyası seç düğmesini kullan veya bir .replay dosyası bırak. Dosyanın analizi tamamlanınca oynatma başlar. Bir olayı seçerek o zamana git. Asker veya araca tıklayarak takip et. Sürükleyerek gez, tekerlekle yakınlaş. Boşluk tuşu oynatır veya durdurur, ok tuşları 10 saniye atlar. Hız 0,25× ile 32× arasındadır. Farklı demo seçildiğinde önceki oturum kapatılır.

Üçgenler asker, kutular araç aktörleridir. Üstteki sayılar son bilet değerleridir. # işaretli numaralar maç içindeki aktörleri tanımlar. Aynı oyuncu yeniden doğduğunda başka bir aktör kullanabilir. Yoğunluk katmanı tüm maçtan saniyede en fazla bir örnek alır ve ilerideki konumları da gösterir. Bu katmanı kapatabilirsin. Izgara dünya koordinatlarını gösterir. V15'ten beri oyunun haritası arka planda durur.

## Kapsam

- Squad 10.7.1, LinuxServer, v7 kapsayıcı, sıkıştırılmamış akış. İki farklı bölüm düzeni otomatik tanınır. Profil seçimi dosya adına veya mod etiketine bağlı değildir.
- Gerçek kayıtlarda sınanan katmanlar modlu Gorodok_Skirmish_v2_WP ve vanilla Tallil_RAAS_v2. Başka sürümler, şifreli veya sıkıştırılmış dosyalar ve farklı mod sınıfları garanti edilmez. Girdi başına 1 GiB ve 5 milyon konum örneği sınırı vardır. Büyük dosyalar için yeterli boş bellek gerekir.
- Bilet ve takım bağları PlayerState ve TeamState gözlemlerine göre çıkarılır. Hasar için pozitif ActualDamage ve güncellenen ServerTimestamp, yaralanma ve imha için ilgili durum bayrakları kullanılır. Hasar ve yaralanma olayları tek başına skor tablosu değildir. Resmi skor V10 ile ayrıca okunur.
- Konumlar en fazla 500 ms ve 30 m içindeki iki örnek arasında sınırlı kübik eğriyle gösterilir. Kısa sürede aşırı büyük konum değişimleri birleştirilmez. 1,2 saniyeyi aşan veri boşluğunda simge gizlenebilir. 3B sahne ve sesler bu sürümde sunulmaz.
- Dosya tarayıcıdaki bir Web Worker içinde okunur. Yükleme API'si, telemetri, kalıcı önbellek veya uzak bağımlılık yoktur. Sayfayı kapatmak oturumu sonlandırır. Girdi sınırları ve hata kontrolleri tam güvenlik denetimi anlamına gelmez.

## Kaynak ve test

index.html, style.css, i18n.js, lang/, player.js, summary.js ve decoder.js çalışır kaynağın tamamıdır. Aynı dizinde tutarak index.html dosyasını açabilir veya statik olarak sunabilirsin. Sunucunun Blob Worker kullanımını engellememesi gerekir. OpenReplay.html aynı kaynakların tek dosyaya birleştirilmiş halidir. Tekrar üretmek için Node.js ile bu klasörde aşağıdaki komutları çalıştır.

```
node build.cjs
node check.cjs
node check.cjs a.replay b.replay
```

check.cjs isteğe bağlı yerel örnekler için kesik dosya denetimi ve bilinen üç kayıt için regresyon kontrolü yapar. Demo dosyaları dağıtıma dahil değildir. Tarayıcı otomasyonu yalnız geliştirici testidir. Chrome ve playwright-core bulunan makinede çalışır.

```
node browser-test.cjs OpenReplay.html a.replay b.replay
```

Bu test bilinen maçlardaki yaralanma ve hareket verisini bekler. Tekrar dağıtımda LICENSE dosyasını koru. MIT lisansı `assets` klasöründeki oyun görsellerini kapsamaz. Depoya kayıtlar ve özel laboratuvar verileri girmez.


## V2 özellikleri

- Birimler sekmesi o anda konumu görülen asker ve araçları listeler. Arama alanı aktör numarası, sınıf ve İsimler açıkken kullanıcı adına göre filtreler. İsimler her dosyada kapalı başlar. Kayıtta bulunan adlar yerel bellekte işlenir. Ekran paylaşımında gizliliğe dikkat edin.
- Seçilen birimin son bilinen HP değeri, yönü, yaralanma durumu, varsa manga nesne referansı ve o ana kadarki pozitif hasar olayı sayıları gösterilir. V3 sayaçları aynı oyuncu durumuna bağlanan askerleri birlikte sayar. V11 ile yerine manga numarası gösterilir, numarası bilinmeyende ağ kimliği kalır. HP boşsa başlangıç canı varsayılmaz. Yön aktörün gövde yönüdür.
- Olay seçimi zamanı durdurur. Kaynağa geç düğmesi, kaynak aktörün hareket kaydı varsa etkinleşir. İsabet çizgileri HitInfo kaydındaki başlangıç ve temas konumudur. Çember işaretleri ekran efektidir, patlama yarıçapı ölçümü değildir. Anatomik bölge yalnız açıkça çözüldüğünde gösterilir.
- Harita seç ile yerel, tam boyutlu bir PNG, JPEG veya WebP seçilebilir. 32 MiB üst sınır uygulanır. Görüntü bu oturumda geçerlidir. Tallil için yaklaşık ±234000 cm, Gorodok için ±203200 cm kullanılır. Kare görüntünün tüm haritayı kapsaması gerekir. Farklı kırpma veya mod ölçeği kaymaya neden olabilir. V15'ten beri oyunun haritaları `assets` klasöründedir.
- Veri tarihinde Actor ID eşleştirilir. Bir oyuncunun farklı doğuşları ayrı olabilir. Aynı maçın konumları, pozitif hasar kayıtları ve biletleri test edilir. Bağımsız sunucu loglarıyla kesin kabul yapılmadı. Kullanıcı adları, harita hizası, atış ve hasar bilgileri otomatik moderasyon kararı için yeterli değildir.


## V3 – Oyuncu takibi ve koltuklar

Birimler sekmesinden bir asker seç. Oyuncu takibi açıksa zaman değiştiğinde aynı PlayerState ile ilişkilendirilen etkin asker izlenir. İsim değişimi veya benzerliği kimlik birleştirme için kullanılmaz. Farklı bağlantılarda farklı kimlik alan oyuncular birleştirilmez. Önceki ve sonraki asker düğmeleri ilgili ilk gözleme gider. Bir asker aktörü geçişi tek başına ölüm veya doğuş kanıtı değildir. Oyuncunun olayları aynı oyuncuya bağlanan hedef ve kaynak kayıtlarını süzer. Etiketler kit ve manga liderliği alanlarından elde edilir, kit boşken sınıf gösterilir.

Araç geçmişinden koltuk başlangıcına atlanabilir. Koltuk numarası nesne referansıdır. İndis, sürücü veya nişancı rolü anlamına gelmez. SeatedPlayer ve SeatedSoldier birlikte okunur. Bitiş zamanı aralığa dahil değildir. Açık kalan kayıt araç kanalının veya demonun sonunda kapanır. Bir yolcu seçildiğinde kamera varsa araç konumunu kullanır. Araç üstündeki sayı eşleşen dolu koltuk sayısıdır. Tek taraflı mürettebatta araç o tarafın rengini alır. Aracı alan manga V11 ile eklendi. Standart hareket alanı olmayan araçlar için konum üretilmez.

Yapılar katmanı FOB radyosu, HAB, rally (RP) ve yakından görünen mühimmat sandığı (AM) oluşturma koordinatlarını gösterir. Görünürlük nesnenin kayıt kanalına bağlıdır. İnşa durumu, HAB kullanılabilirliği ve FOB kaybı V11 ile eklendi.

Üç referans kaydında Tallil, Gorodok 1 ve Gorodok 2 sırasıyla 537, 164 ve 130 koltuk aralığı içerir. V3 sürümünde Tallil’de 48 helikopter ve 3 sabit silah aralığı için araç hareket izi yoktur. Desteklenmeyen veya eksik bloklar için decoder sonucunda seatErrors ve skippedHitInfo bulunur.



## V4 – Hava araçları ve hedefler

Hedefler sekmesi o maçta güncellemesi bulunan hedefleri listeler. Renkler SQSquadState.TeamId ile oyuncu taraflarının tutarlı eşleşmesine dayanır. Kaynaklar çelişirse takım numarası gösterilir. Durum kaydı gelmeden önce sahiplik bilinmiyor olarak kalır. OwningTeam alanında sıfır nötrdür. CapturePercent kaydın ilettiği değerdir. Sahiplik değişimi düğmeleri ilgili zamana gider. Liste maçın tamamından oluşturulduğu için ilerideki hedefleri de gösterebilir. Güncellemesi bulunmayan hedefler için durum üretilmez. Standart dağıtım coğrafi katman içermez. Yerel harita sürümünde eşleşen hedefler Yapılar seçeneğiyle haritada gösterilir.

Hedefler sekmesinden helikopter seçin. Hareket paketi üç vektör, sıkıştırılmış açılar ve zaman alanıyla doğrulanır. Seçilen hava aracının hızı ve dünya koordinatlarındaki Z değeri gösterilir. Bu değer arazi üzerinden irtifa değildir. Z grafiğine tıklayarak uçuş içinde bir zamana gidilebilir. Tüm uçuş rotası gelecekteki örnekleri de gösterir. Uçuşta koltuk değişimi ve yolcu takibi önceki sürümün zaman aralıklarını kullanır.

Tallil'de 2 MI-8 ve 4 Z-8G için 23.346 konum örneği, 48 helikopter koltuk aralığı ve 7 hedef doğrulandı. Üç sabit silah koltuk aralığı standart hareket izi içermiyor. İki Gorodok elinde 4 ve 3 hedef güncelleme aldı. Üç kaydın toplamında 3.292 ilerleme örneği ile 29 sahiplik bildirimi bulundu. Diğer harita, sürüm ve helikopter sınıfları sınanmadı.


## V5 · Atış mesajları ve olası isabet bağlantıları

Atış katmanında kısa sarı işaret namlu yönünün harita düzlemindeki izdüşümünü gösterir. Olaylar → Tek atış adayı seçilince kesikli çizgi mesajdaki başlangıç noktasını kaydedilen isabetle birleştirir. Bu çizgi balistik yörünge değildir. Δt iki demo mesajı arasındaki süredir. Sapma, başlangıçtan isabet mesafesi kadar düz gidildiğinde ulaşılan nokta ile isabet arasındaki 3B uzaklıktır.

Okuyucu Squad 10.7.1 ClassNetCache tablosundaki üç bağımsız MulticastFire mesajını işler. shots içinde zaman, silah aktörü, mesaj türü, konum, yön ve varsa 64 bit referans metin olarak saklanır. Toplu efekt mesajları mermi sayısına eklenmez. Tekil mesaj da tek bir gerçek mermiyi garanti etmez. Hasarın DamageCauser kimliğiyle aynı silahın son 1000 ms içindeki tekil mesajları taranır. En az 1 m mesafe ve 1 m altında sapma aranır. Bunlar deneysel eşiklerdir. Aynı anda birden çok aday varsa seçim yapılmaz. Bir atış birden çok hasara aday olabilir. Bağımsız isabet kimliği ile doğrulama yoktur. Kayıp mesajlar, saçılma, mermi düşüşü ve ağ gecikmesi sonucu değiştirebilir.

Tallil ve iki Gorodok elinde sırasıyla 21397, 6935, 8577 mesaj bulundu. Toplu efektler çıkarıldığında 10874, 2868, 3334 mesaj kalır. Tek adayı olan hasar sayıları 206, 170, 219 ve çok adaylı sayılar 110, 125, 138. Tallil mesajlarının zaman, silah kimliği ve türü yerel Python çıktısıyla satır satır karşılaştırıldı.

## V6 · Mermi kimliği ve efekt temasları

Hedefler altında 64 bit referansı eşleşen kayıtlar seçilebilir. Atışa git, başlangıç konumuna ve mesaj zamanına gider. Temasa git, kayıt saatini temas anına getirir. O anda hedefin hareket verisi varsa kamera hedefi izler. Aksi durumda genel harita açılır. Araçtaki ham temas koordinatı yerel olabileceği için dünya konumu olarak çizilmez. Yalnız araç temasları seçeneği hareket izi olan araçlarla sınırlıdır.

contacts dizisi SQPlayerState.MulticastOnImpact mesajlarını içerir. ref, hassasiyet kaybını önlemek için ondalık metindir. Aynı demoda yalnız bir atış ve bir temas aynı kimliği taşıyorsa ve mesaj sırası uygunsa shot eklenir. state mesajın ait olduğu oyuncu durumudur. Silahı kullanan mürettebatın kimliği ayrıca doğrulanmalıdır. Yüzey etiketi malzeme adından gelir. Mesaj farkı uçuş süresini, temas kaydı da zırh delinmesini veya hasar miktarını kanıtlamaz. Ham temasın kalan alanları tailBits ile izlenir.

Olaylar → Temas eşleşmesi, hasarda görülen silah ve hedef kimliği, isabet ile iz başlangıcının üçer koordinatı ve varsa kemik adı efekt kaydında da aynı olan tekil eşleşmeleri gösterir. İki mesaj arasında en fazla 500 ms fark aranır. Bu filtre mermi kimliğinden bağımsızdır. Temas sırası efekt dizisindeki konumdur. Aynı grupta birden fazla temas olabilir. Dizide çözülemeyen öğeler null olarak korunur. V5 olası atış çizgisi hâlâ geometrik adaydır.

Tallil, Gorodok 1 ve Gorodok 2 sırasıyla 1020, 47 ve 61 kimlik eşleşmesi içerir. Bunların 64, 15 ve 14 tanesinde izlenen bir araç hedeflenir. Efekt dizilerindeki 12297, 5412 ve 6834 öğenin Tallil'deki altısı eksiktir. Hasar kaydıyla tekil efekt eşleşmeleri 569, 494 ve 667. Tallil'deki bir hasarın iki olası efekt teması vardır. İki Gorodok elindeki 108 kimlik eşleşmesi önceki Python çıktısıyla zaman, referans, durum, yüzey, hedef ve ham isabet alanlarında karşılaştırıldı. Test edilen sürüm 10.7.1 ile sınırlıdır.


## V7 · Açılış, oynatıcı ve temas sırası

Açılıştaki 60 saniyelik örnek, yerel çizilen temsili bir harita ve hareketlerden oluşur. Kılavuz dosya yolunu ve kısayolları gösterir. Katmanlar menüsünde harita parlaklığı ve görünürlük ayarları bulunur. J ve K olay listesindeki bir önceki veya sonraki kayda gider. F haritayı sığdırır. Zaman çizelgesindeki işaretler olay filtresini izler.

Olaylar → Ön temaslı hasar, aynı efekt dizisinde ilgili hasar temasından önce en az bir kayıt olan olayları seçer. Tallil ve Gorodok ellerinde 30, 34 ve 57 kayıt var. Temasların aynı mermiye ait olduğu, zırhı deldiği veya önceki yüzeyin farklı olduğu varsayılmaz. İkinci nokta alanları 3216, 2239 ve 2927 kayıtta okundu. Sıfır olmayan ikinci nokta için gösterilen aralık iki konum arasındaki Öklid uzaklığıdır.

Hedefler → Yalnız araç temasları listesindeki kara araçları için aktörün son kayıtlı konumu, yatış, eğim ve yönü kullanılarak yaklaşık dünya koordinatı hesaplanır. Ham noktası araç merkezinden 25 metreden uzak kayıtlar ve hava araçları kapsam dışıdır. 74 tahminin 62 tanesinde konum örneği 250 ms veya daha yenidir. Bu eşik görselleştirme tercihidir. Eski örneklerde işaret gizlenir. 29 Gorodok dönüşümü yerel Python hesaplarıyla karşılaştırıldı. Örnek zamanının ve koordinat çerçevesinin bağımsız oyun içi doğrulaması yapılmadı.

## V8 · Maç özeti

Dosya açılınca Özet sekmesi gelir. J ve K tuşları buradan Olaylar sekmesine geçer. Bilet grafiği iki tarafın son bildirilen değerlerini basamaklı çizer, grafiğe tıklayınca o ana gidilir. Üstteki büyük sayılar bir takımın bileti bittiği andaki değerlerdir (V9). Hiçbir takımın bileti bitmediyse kayıttaki son değer gösterilir. Özet maçın tamamından hesaplanır ve ilerideki olayları da gösterir.

Yaralanma kaydı, bIsWounded işareti ile pozitif hasar aynı askerin aynı ağ güncellemesinde geldiyse o hasarın kaynağına, silahına ve bölgesine bağlanır. Süreye dayalı tahmin yapılmaz. Tallil ve iki Gorodok elinde sırasıyla 334, 255, 314 yaralanmanın 326, 251, 308 tanesi hasar kaydına, 248, 236, 294 tanesi kaynak askere bağlandı. V9 bu sayıları artırdı. Kalanlarda kaynak boş bırakılır.

Dönüm noktaları hedef sahipliği değişimleriyle yoğun çatışmaları zaman sırasına koyar. Bir çatışma, bir yaralanmanın 30 saniye öncesi ve sonrası ile 150 m çevresindeki en az 5 yaralanmadır. En kalabalık en çok 8 grup gösterilir ve bir yaralanma tek gruba girer. Yaralanmaların tamamı tek taraftaysa ve 10 saniye içinde olduysa grup Toplu kayıp adını alır. Araç imhası, grubun 5 saniye öncesi ile sonrası ve 150 m çevresinde sayılır. Bu eşikler deneyseldir. Yakın zamanda konumu bilinmeyen yaralanmalar gruplara katılmaz. Üç kayıtta 312, 251 ve 311 yaralanmanın konumu bulundu.

Oyuncular tablosu V10 ile oyunun kendi skor kaydını gösterir (V10 bölümü). Önceki sürümlerdeki olaydan sayılan Yaraladı, Yaralandı ve Hasar sayıları summarize çıktısında wounded, downs ve hits olarak durur. Moderasyon kararı için yeterli değildir. İsimler kapalıyken yalnız oyuncu numarası görünür. Sunucu günlüğü karşılaştırması V9 bölümündedir.

Hesaplar summary.js içindeki summarize fonksiyonundadır. check.cjs bu fonksiyonu yapay bir maçla ve isteğe bağlı kayıtlarla sınar.

## V9 · Sunucu günlüğüyle karşılaştırma

Tallil_RAAS_v2 kaydı aynı maçın sunucu günlüğüyle karşılaştırıldı. Günlükteki 334 Wound satırının tamamı kayıttaki 334 yaralanmayla aynı kurban ve aynı an için eşleşti. İki saat arasındaki fark maç boyunca yaklaşık 3 saniyeye kadar düzenli büyür, eşleştirme bu kaymayı izler. Silah sınıfı karşılaştırılabilen 266 yaralanmanın 266'sında aynıydı. Kaynak askere bağlanan 281 yaralanmanın 281'inde saldırgan aynıydı. Saldırganlar karıştırıldığında yalnız 10 tanesi eşleşti. Hasar sütununun dayandığı 939 hasar kaydının 921 tanesi de günlükte bulundu ve kaynağı bilinen 703 tanesinin 703'ünde saldırgan aynıydı. Bunların 80'inde günlük kurbanın adını yazmadığı için eşleştirme an ve miktarla yapıldı. 18 kayıt satırı ile 25 günlük satırı eşleşmedi. Bu sonuç tek maça dayanır, Gorodok kayıtları için günlük karşılaştırması yapılmadı.

Karşılaştırma üç düzeltme getirdi:

- Araç silahlarında kayıt atan oyuncuyu bildirmez. Silahın kulesi, kulenin koltuğu ve o anda koltukta oturan asker kayıttan izlenerek kaynak bulunur. Zincir kopuksa kaynak boş kalır. Tallil ve iki Gorodok elinde 33, 14, 14 yaralanma böyle bağlandı, Tallil'deki 33'ün tamamı günlükle aynıydı. Kaynağı bilinen yaralanmalar 281, 250, 308 oldu.
- Hasarın nedeni kurbanın kendi gövdesiyse kaynak kurbanın kendisidir. Önceki sürüm bir kayıtta eski saldırganı gösteriyordu.
- Maç sonucu bir takımın bileti bittiği andan okunur. Tallil için 253, oyunun bildirdiği sonuçla aynıdır. V8 maç bittikten sonraki 247 değerini gösteriyordu.

V9'da Tallil'deki 53 yaralanmanın kaynağı boş kaldı, V10 bunların 47'sini bağladı. Çoğu 30 mm patlayıcı, roket, bombaatar ve havan mermisidir. Bu yüzden 114 oyuncunun en az 11'inde Yaraladı sayısı gerçekten düşüktür, toplam fark en az 46'dır. Bu silahları kullanan mürettebat tabloda olduğundan geride görünür.

## V10 · Oyunun kendi skoru, ölümler ve canlandırmalar

Kayıt, oyunun skor tablosunu da taşır. SQPlayerState içindeki PlayerStateData alanı bir bit maskesi ve yalnız değişen sayaçlardan oluşur. Okunan sayaçlar öldürme, araç imhası, ölüm, yaralama, takım arkadaşı öldürme, iyileştirme, canlandırma, takım çalışması, hedef ve çatışma puanıdır. Alan adları kayıtta yazmaz. Çatışma dışındaki dokuz sayacın anlamı, oyuncu toplamlarının SQTeamState içindeki adlı takım toplamlarıyla eşleşmesinden çıkarıldı:

| Kayıt | Öldürme | Ölüm | Yaralama | Canlandırma |
|---|---|---|---|---|
| Tallil | 236 / 236 | 260 / 261 | 323 / 323 | 80 / 80 |
| Gorodok 1 | 191 / 191 | 192 / 192 | 255 / 255 | 54 / 54 |
| Gorodok 2 | 237 / 237 | 238 / 238 | 318 / 318 | 67 / 67 |

Diğer beş sayaç da üç kayıtta aynıdır. Tallil'deki bir ölümün olası nedeni V12 bölümündedir. 5. ve 12. bitin anlamı doğrulanmadığı için adlandırılmadı, 5. bit bIsWounded sayısına yakın ama eşit değildir. Steam, EOS ve parti kimlikleri okunmaz.

- Oyuncular tablosu maçın son değerlerini gösterir. Bir asker seçilince Skor satırı o andaki değeri verir. Yaralama sayacı, düşmeden ölen rakipleri de içerir.
- Yeniden bağlanan oyuncu yeni bir PlayerState alır ve oyun eski sayaçları ona taşır. Eski kaydın kanalı daha önce kapandıysa ve ilk değerler onun son değerleriyle birebir aynıysa eski satır boş gösterilir, böylece skor iki kez sayılmaz. İsim kullanılmaz. Gorodok 2'de bir oyuncu böyledir.
- Ölüm olayı bKilled işaretidir. Üç kayıtta 273, 195, 240 ölüm var. Oyun bunların 14, 3, 3 tanesini oyuncunun sayacına yazmaz. Bu 20 ölümün 19'unda hasar kaydı yoktur ve can -300 değerine iner. Günlük bu ölümleri de yazar. Nedeni V13 bölümündedir.
- Canlandırma, ölüm olmadan kalkan yaralı işaretidir. 80, 54, 67 olay oyunun canlandırma toplamıyla aynıdır.
- Kazanan, bilet sayısı olmadan da gelebilir (Al Basrah Invasion). O zaman son bilet değeri kullanılır.
- Maç sonucu oyunun bildirdiği kazanan takım ve bilettir. Üç kayıtta 253, 142, 94, V9'un hesabıyla aynıdır.

Skor sayaçları olaydan sonra en çok yaklaşık bir saniye içinde değişir. Kaynağı kayıtta olmayan bir yaralanmanın, ölümün ya da canlandırmanın çevresinde (150 ms öncesi, 1100 ms sonrası) sayacı artan tek uygun oyuncu varsa ve o artışa başka bir olay talip değilse kaynak o oyuncudur. Aksi halde boş kalır. Bu kaynaklar tallied işareti taşır ve ekranda "skor sayacından" yazar. Sınama için kaynağı zaten bilinen 804 yaralanmanın kaynağı gizlendi, yöntem 721 tanesine kaynak buldu ve 721'i doğruydu. Son yaralayanı kayıttan bilinen 510 ölümün 492'sinde öldüren aynı kişiydi. Kalan 18'in 15'inde öldüren, yaralanma ile ölüm arasında kurbana hasar vermişti, 3'ünde son yaralayan aynı taraftan ya da kurbanın kendisiydi. İki tarafın da konumu bilinen 160 canlandırmanın 160'ında canlandıran kurbana en çok 2,2 m uzaktaydı. Rastgele bir takım arkadaşının 5 m içinde olma oranı yaklaşık %1'dir. Bu ölçümleri yapan betikler pakete dahil değildir.

Tallil ve iki Gorodok elinde kaynağı bilinmeyen yaralanma 53, 5, 6 iken 6, 1, 0 oldu. Öldüreni bulunan ölüm 198, 163, 201, canlandıranı bulunan canlandırma 80, 54, 65 tanedir.

V10 sonuçları V12 bölümünde sunucu günlüğüyle karşılaştırıldı. Kayıtta bulunup henüz okunmayan başlıca veriler: motor durumu, taret canı, şarjör ve atış modu, manga kurucusu ve kilidi, komutan ve sunucu tick hızı.

## V11 · FOB, yapılar ve araç sahipliği

Hedefler sekmesindeki FOB kartları seçili andaki mühimmatı, inşa puanını, radyonun canını, HAB durumunu, diğer yapı sayısını ve kuran oyuncuyu gösterir. Karttaki saatler kuruluşa, HAB'ın ilk açılışına ve FOB'un sonuna gider. Biten FOB'lar Özet sekmesinde de yer alır. Haritada yapıların altındaki çizgi tarafı gösterir. Kesikli çerçeve HAB'ın kapalı, kırmızı çerçeve radyonun kanıyor olduğunu belirtir. RP yanındaki sayı manga numarasıdır. YP diğer yapılardır (havan, sabit silah, tamir istasyonu, engel, mayın). AM ve YP yalnız yakından, YP'nin adı daha da yakından görünür. Araç seçilince aracı o anda almış olan manga yazar.

Alan adları kayıttadır, değerlerinin anlamı yazmaz. Aşağıdaki yorumlar, türetildikleri alanlardan bağımsız verilerle sınandı ve check.cjs içinde kontrol edilir:

| Yorum | Sınama | Sonuç |
|---|---|---|
| HAB açık veya kapalı | HAB'ın 15 m yakınında beliren askerler | 219 / 219 HAB açıkken. 48 dakikalık kapalı sürede hiç yok |
| Kanarken biten FOB düşürülmüştür | Aynı anda takımın bilet değişimi | 7 / 7 FOB'da tam 20 bilet kaybı. Kanamadan biten 3 FOB'da kayıp yok |
| Aracı alan manga | Araca binen oyuncunun mangası | 712 / 828 aynı manga. Alan mangalar aynı takım içinde karıştırılınca ortalama 69 |

- HAB açık sayılması için inşası bir kez tamamlanmış, radyosu ayakta ve doğmaya açık olmalı, bSieged işareti bulunmamalı ve doğma noktası oluştuktan sonra yaklaşık 30 saniyelik geri sayım bitmiş olmalıdır. bSieged alanı ekranda "düşman baskısı" diye geçer. Hangi koşulda açıldığı kayıtta yazmaz.
- BuildState 0 tam, 1 kısmi, 2 inşa edilmemiş olarak okunur.
- "Kaldırıldı" yalnız FOB'un kanamadan ve bilet kaybı olmadan bittiğini söyler. Kimin düşürdüğü ya da kaldırdığı V13 bölümündedir.
- Kuran oyuncu PlacedBy denetleyicisinden bulunur. Ayrı bir alan olan Instigator askerinin oyuncusu, ikisinin de bulunduğu 94 yapının 94'ünde aynıydı. Yapıyı küreyle kimin inşa ettiği bilinmez. Haritayla gelen, bir FOB'a bağlı olmayan mühimmat sandıklarında kuran yoktur.
- Manga numarası, kayıtta adı yazmayan 253 numaralı alandan okunur. Takım içinde 1'den başlayıp sıralı gittiği için böyle yorumlandı. Manga dağılıp yenisi kurulunca yeniden kullanılabilir. Üç kayıttaki 15 yeniden kullanımın hiçbiri zaman olarak çakışmaz. Manga adı ve kurucusu okunmaz.
- Üç kayıtta 10, 3, 4 FOB, 7, 2, 3 HAB ve 43, 5, 5 diğer yapı var. Günlükle karşılaştırma V12 bölümündedir.

## V12 · Üç maçın sunucu günlüğüyle karşılaştırılması

V10 ve V11 verileri üç maçın sunucu günlüğüyle karşılaştırıldı. Günlükte kimlikler karıştırıldı, IP adresleri ve manga adları çıkarıldı. Aşağıdaki sayılar Tallil, el 1 ve el 2 sırasındadır.

| Veri | Günlükle karşılaştırma |
|---|---|
| Yaralanma | 334, 255, 314 kaydın tamamı günlükte var. Günlükte fazladan el 1'de bir tane |
| Yaralayan | Kaynağı bilinen 328, 254, 314 yaralanmanın tamamı doğru |
| Ölüm | 273, 195, 240 kaydın tamamı günlükte var. Günlükte fazladan 2, 0, 1 tane |
| Öldüren (skor sayacından) | 198, 163, 201 ölümün tamamı doğru |
| Canlandırma ve canlandıran | 80, 54, 67 olay aynı. Bilinen 80, 54, 65 canlandıranın tamamı doğru |
| Oyuncu başına öldürme ve canlandırma sayacı | 112, 40, 40 kişinin tamamında aynı |
| Kuran oyuncu, takım ve konum | Günlükte kuranı yazan 66, 18, 25 yapının tamamında aynı |
| Manga numarası | Kayıt sırasında kurulan 10, 5, 4 manganın tamamında aynı |
| Maç sonucu | Kazanan ve bilet sayısı üç maçta aynı |

- **Yeni:** Öldüreni bulunamayan ölümde, araya canlandırma girmediyse son yaralayan öldüren sayılır ve ekranda "son yaralayan" yazar. Günlük 115 ölümün 115'inde aynı kişiyi verdi. Bir ölümde günlük kimseyi yazmadı. Kendi kendini yaralayanlar boş bırakılır. Öldüreni bilinen ölüm 198, 163, 201 iken 245, 193, 240 oldu.
- Kalan 28, 2, 0 ölümün çoğunda günlük de ölenin kendisini yazar ya da kimseyi yazmaz.
- Yaralama sayacı, rakibe verilen yaralanmalarla yaralanmadan ölen rakiplerin toplamıdır. Bu toplam 108/112, 40/40 ve 40/40 kişide tutar.
- Ölüm sayacı günlükten 15, 3, 3 eksiktir. Nedeni V13 bölümündedir.
- Günlükte olup kayıtta olmayan 3 ölümde askerin o andaki kaydı bulunamadı. Tallil'deki biri, askerin kayıttan çıktığı ana denk gelir ve takım toplamındaki bir ölümlük farkın olası açıklamasıdır.
- Kayıt başlamadan kurulan mangalarda günlükteki kurucu sonradan manga değiştirmiş olabildiği için o satırlar sonuç sayılmadı.
- Yapı canı, art arda gelen isabetlerin sonunda 48 durumun 43'ünde günlükle aynıydı. Diğer 5'i V13 bölümünde açıklanır.
- Günlük mühimmat, inşa puanı, HAB'ın açık olup olmadığı ve aracı alan mangayı yazmaz. Bunlar V11 bölümündeki sınamalara dayanır.
- FOB kürekle sökülünce söken günlükte görünmez. V13 bunu kayıttan çıkarır.

## V13 · Açık kalanlar

Çözücü V12 ile aynıdır, yenilikler özet ve ekrandadır.

- **Farklı çıkan 5 yapı canı:** Çözücü hatası yoktu. İkisinde aynı sunucu karesinde iki isabet vardı ve kayıt son değeri taşır. İkisinde radyo zaten patlamayla inebildiği en alt can olan 24'teydi. Birinde havan aynı anda yok olmuştu. Karşılaştırma düzeltilince 46 durumun 45'i aynı, biri yok olma anıdır.
- **Skora yazılmayan ölümler:** Oyun, takım arkadaşının neden olduğu ölümü ölenin sayacına yazmaz. Günlükte takım arkadaşına yazılan 14, 3, 3 ölümün hiçbiri sayılmamış, diğer 688 ölümün hepsi sayılmıştır (birinde ölenin skor kaydı hiç yok). Böyle bir ölüm seçilince ekranda yazar. Kayıt takım arkadaşını kendi başına 10, 2, 3 ölümde bilir.
- **FOB'u söken:** Kürek radyonun canını 1,44 saniyede bir 6 ya da 12 düşürür. Üç kayıttaki 102, 110 ve 112 rakip kürek adımının tamamında radyonun 2 m yakınında bir rakip vardı. Başka anlarda bu oran 94/1861, 68/2270 ve 11/4233'tür. En az üç adımda yalnız olan ya da kesintisiz sökme boyunca hep orada kalan tek oyuncu "Söken" diye yazılır. Diğerleri yalnız "Sökülürken yanında" diye geçer. Günlük kürekle sökmeyi yazmadığı için bu sonuç günlükle doğrulanamaz.
- **FOB'u vuran:** Radyoya isabet eden merminin temas kaydındaki oyuncudur. Günlükteki 47 isabetin 47'sinde aynıydı ama hepsi tek radyo ve tek atıcıdır. El bombası ve yerleştirilen patlayıcıda atan bulunmaz, ekranda "Bir kısmı patlamayla" yazar.
- **Kaldırılan 3 FOB** kendi takımının kürek adımlarıyla bitmiştir.

Ekrana eklenmeyen bulgular:

- İkmal: Mühimmat ve inşa puanı neredeyse hep 100'er artar. 490 mühimmat artışının 479'unda ve 261 inşa artışının tamamında 200 m içinde ikmal aracı olabilecek bir araç vardı. Rastgele anlarda bu oran zaten %94, %63 ve %58 olduğu için tek başına zayıf kanıttır.
- Mühimmat düşüşlerinin 66/70, 97/97 ve 151/204'ünde aynı takımdan biri ya da bir araç yapıya 3 m'den yakındı. Rastgele anlarda oran %27, %40 ve %50'dir.
- İnşa maliyeti türe göre sabit görünür: HAB 500, mühimmat sandığı 100, havan 300, ATGM 600, tamir istasyonu 500, sabit makineli 150-200, merdiven 25. Bir HAB 400, bazı Hesco duvarlar 50 göründü. Aynı anda gelen 100 puanlık ikmal bunu açıklar ama ayrıca doğrulanmadı.
- Araç alma: Alınma anında araca binen olan 22 durumun 21'inde binen, alan mangadandı. 71 durumda o anda binen yoktu.
- bSieged: Yakında rakip varken açılıyor ama tek bir mesafe ya da sayı kuralı üç kaydı birden açıklamadı. Kuralı bilinmiyor.

## V14 · Yeni arayüz ve diller

Çözücünün okuduğu veri V13 ile aynıdır. Yalnız hata metinleri koda dönüştü (`error.container` gibi), çevirisi ekranda yapılır.

| Eski ad | Yeni yer |
|---|---|
| Birimler | Oyuncular → Şu an haritada |
| Özet içindeki oyuncu tablosu | Oyuncular → Skor tablosu |
| Dönüm noktaları | Özet → Önemli anlar ve zaman çizgisindeki rozetler |
| Hedefler | Hedefler ve FOB'lar |
| Mermi kimliği ve efekt temasları | Hedefler ve FOB'lar → Gelişmiş |
| İsimler | Katmanlar → Oyuncu adları |

- Metinler lang/ altındadır. Dil sırasıyla bağlantıdaki `?lang=` değerinden, kayıtlı seçimden ve tarayıcı dilinden bulunur, desteklenmiyorsa İngilizce açılır. Tarayıcıda yalnız dil seçimi saklanır.
- Yakın görünümde asker etiketi manga numarası ile kit adıdır. Oyuncu adları açılınca ad yazar.
- Olaylar sekmesi dışında zaman çizgisindeki gri sütunlar yaralanma ve ölüm yoğunluğudur. Olaylar sekmesinde süzülen olaylar tek tek görünür.
- Zaman çizgisinde birbirini örten rozetler ikinci satıra iner ya da birkaç piksel kayar. Tıklanınca kendi anlarına giderler.

## V15 · Sürümler, araç parçaları, simgeler ve mangalar

- **Başka sürümler:** Kayıt sürümü okunur. 10.6.0 ve 10.7.1 dışındakiler uyarıyla açılır. Böyle bir kayıtta okuma hatası çıkarsa ekran bunun sürümden olabileceğini söyler.
- **Geç gelen şema:** Bir yapıyı yapı yapan `OwningFob` alanı, sınıfın şemasına ilk yapı konduktan sonra gelebilir. Bu yüzden adaylar açılışta tutulur, yapı olmayanlar en sonda elenir. Böylece Tallil 106 yerine 128, Yehorivka 102 yerine 128 yapı gösterir.
- **Harita işaretleri:** Manga ve tim liderlerinin işaretleri oyunun `MapMarkerManagerComponent` listesinden gelir. Kayıt mangayı ve tim numarasını yazar, işareti koyan oyuncuyu yazmaz. `Option_` ve `GridHeader_Spotted_` işaretleri düşmanı gösterir: altı maçta HAB, FOB ve rally işaretlerinin 60 metre yakınında yapı bulunan 69'unun hepsinde yapı karşı tarafındır. 5 dakikadan eski işaretler soluk çizilir. `Director` işaretleri oktur: uzunluk (cm) ve harita açısı (derece). Aynı manganın 8 saniye içinde koyduğu 16 ok çiftinin 7'sinde ilk ok ikincinin başında biter, öbür yönlerde bu en çok 2'dir. `CO_Orderline` tek kez görüldü, ucu olmadan çizilir.
- **Hedef yerleri:** `zones.js` oyunun harita dosyalarından üretilir. Oyunda olmayan mod katmanlarında hedefler haritada görünmez, listede görünür.
- **Telsiz menzili:** Halka 150 metredir. Kayıtlardaki yapıların hiçbiri telsizinden daha uzakta değildir.
- **Invasion hedefleri:** Bu modda hedefin parçası `SQCaptureZoneInvasion` adını ve kendi şemasını taşır. Al Basrah maçında iki noktanın alınışı, saldıran tarafın bilet artışından en çok bir saniye öncedir. Hiç değişmeyen hedefler kayıtta değer taşımaz, bu yüzden listelenmez.
- **Açılıştaki ölçek:** Sıkıştırılmamış vektör üç double, yani 192 bittir. Bazı patlayıcılarda görülür.
- **Araç parçaları:** Motor, palet, tekerlek, rotor ve mühimmatlık canı parçanın kendi kaydından gelir. Alan numarası sabit değildir, kayıttaki şemadan bulunur. Parça kaybının 300 ms yakınında aynı parçayı adıyla yazan bir isabet arandı: Tallil 293/313, el 1 71/76, el 2 62/68, Narva 373/424.
- **Darbe:** 300 ms içindeki kayıplar tek darbedir. Oyun canı ancak değişince gönderir, bu yüzden ilk darbenin büyüklüğü bilinmez. O satırda kayıp yerine kalan can yazar. Vuran, yalnız o anki isabetlerin hepsi aynı oyuncuyu gösteriyorsa yazılır.
- **Yanma:** Yanan araç saniyede bir aynı miktarda, 2,5 ile 5,8 arasında gövde canı kaybeder (paletliler en hızlısı). Bir saniye arayla gelen, eşit ve 2,3 ile 6,5 arasındaki gövde kayıpları tek "Yanma" satırıdır. Kayıt nedeni yazmaz, bu bir çıkarımdır. Başka büyüklükteki ya da ikisinde de vuranı yazan kayıplar birleştirilmez.
- **Aynı anda canlandırma:** Birkaç kişi aynı anda canlandırınca skor sayacı tek başına kimin kimi kaldırdığını söylemez. Sayacı artan oyunculardan yaralının 5 m yakınında yalnız biri varsa canlandıran odur ve ekranda "yanındaki tek aday" yazar. Beş tam maçta sayaçla kesin bilinen canlandırmalarda en yakın aday kuralı hiç yanılmadı, bilinmeyen 16 olayın 16'sı çözüldü.
- **Simge ve harita:** atlas.js, oyundaki sınıf adlarını simge adlarına bağlar ve haritaların kapladığı alanı verir. Görüntüler oyundan alınmıştır. `assets/icons` ve `assets/maps` sayfanın (ya da OpenReplay.html dosyasının) yanındaysa kendiliğinden kullanılır. LICENSE oyun görüntülerini kapsamaz. Oskil ve Skorpo için oyunda birden çok ölçü bulundu, en sık geçeni kullanılır ve kayıtla sınanmadı.
- **El bombası ve sis:** Her kaydın sahibi atan oyuncudur ve atış, atanın o anki konumundan en çok 2,8 m uzakta başlar (ortanca 0,7 m). Hasar kaydındaki patlama noktası atanın bombasına 2 m'den yakınsa o an kullanılır. Dört maçta 55 patlama böyle bulundu, uzaklığın ortancası 7 cm'nin altındadır. El bombaları atıştan 4,0 ile 4,13 sn sonra, VOG 3,12 sn sonra patlar. Hasar kaydı olmayan bombada patlama anı bu süreden hesaplanır.
- **Sis:** Kayıt sisin yerini, rengini ve 120 saniyelik ömrünü verir, bulutun büyüklüğünü vermez. Haritadaki 10 m yarıçaplı daire simgedir. Araç sis atıcısı ve havan sisi için kayıtta nesne yoktur.
- **Dron:** Yol, kayıttaki konumlardır. Pilot, dronun sahibi olan oyuncudur.
- **İHA:** Uçak kayıtta konum olarak gitmez. Oyun onu seçilen noktanın çevresinde dönen bir kolun ucuna asar. Noktayı, kolun boyunu ve açısını kayıt verir, haritadaki yer bunlardan hesaplanır. Oyun dosyasındaki hesapla aynıdır, ekran görüntüsüyle karşılaştırılmadı.
- **Mangalar:** Kuran, kayıtta ad olarak durur. Ad tek bir oyuncuyla birebir eşleşirse o oyuncu gösterilir ve isimler kapalıyken numarası yazar. Kuranın Steam kimliği okunmaz. Dört maçtaki 86 manganın 84'ünde ilk lider kurandır. Hiçbir manga dakikalık örneklerde 9 kişiyi geçmedi.
- **Komutan:** Takımın komutan kaydından gelir. Dört komutanlığın dördünde de komutan, komuta mangasının lideriydi. Gorodok kayıtlarında komutan kapalıdır.

## Silah yönü, duruş, yük ve doğuş noktaları

- `match.guns`: taret ve sabit silahların yönü. Araçta dünya yönü aracın yönü + `base` + dönüştür, `on` varsa taşıyan silahın dönüşü de eklenir. Yakınında tek silahlı araç bulunan atışlarla karşılaştırıldı: altı kayıtta ortanca fark 0,2-0,6 derece, atışların %91-99'u 10 derecenin içinde. Kapı silahları, periskoplar ve komutan kuleleri çizilmez, bağlantı açıları bilinmiyor.
- Seçilen askerin duruşu, eğilmesi, elindeki silahı ve mermisi gösterilir. Mermi sayısı yarım saniyede bir yazılır ve atış sayısıyla tam tutmaz, bu yüzden "yaklaşık" denir. Hiç sayı yazılmayan eşyalarda mermi gösterilmez.
- Araçta taşınan inşaat ve mühimmat miktarı gösterilir.
- HAB'ın açık olup olmadığı artık kendi doğuş noktasından okunur (`match.spawns`). Yeniden kurulan HAB'ın her kuruluşta yeni bir doğuş noktası olur. Kapalı HAB kesikli çizilir. Rally kapalıyken de kesiklidir, yakından bakınca sonraki dalgaya kalan saniye yazar.
- Dosya sınırı 1 GiB. Bit konumları veri parçasının başından sayılır, dosyanın başından sayılsaydı 512 MiB'ta taşardı. Araya boş parça konarak 663 MB yapılan kayıt, küçük hâliyle aynı sonucu verdi.

## Sunucu hızı, ping, bayraktaki üstünlük ve telsiz

- `match.server`: sunucunun saniyedeki güncelleme sayısı, 10 saniyede bir. Sayacın yanında yazar, zaman çizgisinde 40'ın altı sarı, 20'nin altı kırmızıdır. İki maçta ortalama ve en düşük değer sunucu günlüğüyle aynıdır.
- `match.players[].ping`: 4 ms adımlı, en çok 1020 yazılır. Ayrı bir kaynakla sınanmadı.
- `objectives[].advantage`: bayrakta kaç kişi üstün olunduğu. Takım kayıtta yazmaz, alan takım ya da sahibi olarak yorumlanır. Üç kayıtta bayrağın 90 metre çevresindeki askerler sayıldı: takımı belli ve sayıca fark bulunan 727 örneğin 724'ünde aynı takım öndeydi. Takım belli değilse yalnız sayı yazılır.
- `match.idleZones`: içinde asker durmuş ama el değiştirmemiş bayraklar. Sahipleri kayıtta yoktur, panelde böyle söylenir ve haritada çizilmez.
- Asker izindeki `radio`: elini telsize götürme hareketi. Altı kayıtta 4699 kullanımın hepsi o anki manga lideriniydi. Ses ve kanal kayıtta yoktur.
- `squads[].built` gösterilmez, hangi yapıları saydığı bilinmiyor.

## Maç karnesi ve resimler

Karneyi `summary.js` içindeki `cardsOf` hesaplar, `player.js` ekrana ve resme çizer.

- **Üstteki sayılar** oyunun kendi sayaçlarıdır, skor tablosuyla aynıdır. **Listeler** olaylardan gelir. Yedi kayıtta oyunun saydığı yaralamaların %98-100'ünde kimin yaralandığı bulundu, hiçbir oyuncuda oyunun saydığından fazlası çıkmadı. Eksik kalan sayı karnede yazılır.
- Yaralanmadan ölen rakip de oyunun yaralama sayacına girer. Silahı, aynı andaki hasar kaydından alınır. Silah yaralamaların %77-95'inde bilinir, kalanında "Silah kayıtta yok" yazar.
- Mesafe, iki askerin o andaki konumundan yatay olarak hesaplanır. Hasar kaydındaki `origin` bunun için kullanılmaz: vurulan noktanın yanındadır, vuran askerden ortanca 29-60 m uzaktır.
- Vuran oyuncu, rakibi ölmeden sunucudan çıkarsa oyun öldürmeyi saymaz (üç örnek). Olaylardan sayılan öldürme bu yüzden bir fazla olabilir, karnede oyunun sayısı yazar.
- Yeniden bağlanan oyuncunun iki kaydı (`restored`) tek karnedir.
- Manga karnesinde bir oyuncunun yalnız o mangadayken yaptıkları vardır. Oyunun sayaçlarının giriş ve çıkış anındaki farkı alınır.
- Resimler tuvale çizilip PNG olarak indirilir. Diskten açılan sayfada tarayıcı oyunun görselleri çizilmiş tuvali kaydettirmez. O zaman resim görseller olmadan yeniden çizilir ve bu söylenir.

## Küçük maç dosyası ve örnek maç

`pack.js` çözülmüş maçı `.openreplay` dosyasına yazar ve geri okur. Dosya `OPENREPLAY1` satırıyla başlar, gerisi gzip'tir: önce JSON, sonra fark olarak yazılmış sayı sütunları.

- **Seyreltme:** Kalan iki örnek arasındaki doğru üzerinde kalan konumlar atılır. Sınırlar x ve y için 25 cm, yükseklik için 50 cm, yön için 8 derece, araç eğimi için 5 derecedir. Yedi kayıtta en büyük yatay sapma 36 cm'nin altında kaldı. Dosya açılınca atılan yerlere en çok 250 ms arayla ara noktalar konur.
- **Korunanlar:** 500 ms'yi aşan boşluklar aynen kalır. Olayların, bir de can kaybeden yapıların yakınındaki askerlerin o andaki örnekleri atılmaz. Bu sayede özet, FOB'u kimin söktüğü ve bütün karneler aynı çıkar, `check.cjs` bunu her kayıtta karşılaştırır.
- **Yuvarlama:** Yalnız konumlar, doğrultular ve açılar yuvarlanır (0,01 cm ve 0,1 derece). Puan, can, bilet ve bayrak gibi bütün başka sayılar kayıttaki gibi kalır. Yuvarlanınca 441,4999 puan ekranda 1 fazla, çok yavaş ele geçirme de sıfır oluyordu.
- **Atılan alan:** `look` (bakışın dikey açısı), hiçbir yerde gösterilmediği için.
- **Adlar:** `players[].alias` dosyaya yazılmaz, istenirse yazılır. Sınama, kayıttaki adları açılmış dosyanın içinde arar.
- **Boyut:** Beş büyük kayıtta 1,8-5,7 MB. En büyüğü 343 MB'tan 5,7 MB'a indi.
- **Örnek maç** `assets/sample.js` içindedir: adsız Tallil dosyası, base64 olarak. Sayfanın bağlantı açması yasak olduğu için (`connect-src 'none'`) betik olarak yüklenir. Biçim değişirse örnek yeniden üretilmelidir, her yenileme depoya yaklaşık 6 MB ekler.
- **Sürüm:** Okuyucu yalnız 1. sürümü tanır ve başkasına "daha yeni sürüm gerekir" der. Sürüm ilk kez artınca eski dosyalar da okunmalı ya da onlara ayrı bir mesaj yazılmalı.

Kayıt alma rehberindeki ayarlar oyunun örnek `Server.cfg` dosyasındaki açıklamalardan ve sunucu sağlayıcılarının rehberlerinden alındı, bu projede ayrıca denenmedi. Oyuncunun kendi bilgisayarında alınmış yalnız üç kısa atış alanı kaydı okundu.

## Bir anı paylaşma: resim, video, bağlantı

Haritadaki kamera düğmesi tek pencere açar (`moment.js`). Önizleme, videonun çizildiği tuvalin kendisidir.

- **Çizim:** `mapPicture` haritayı başka bir boyut, an ve kamerayla başka bir tuvale çizer. Oynatıcının durumunu aynı çağrı içinde geri koyar, araya hiçbir `await` girmez.
- **Video:** Kareler tek tek çizilip tarayıcının `VideoEncoder` arayüzüyle H.264'e çevrilir. Ekran kaydı değildir, bu yüzden yavaş bilgisayar kare atlatmaz. 30 kare/sn, 1280×720, sessiz. Bit hızı dosya yaklaşık 9 MB'ı aşmayacak şekilde seçilir. Ölçüm (Chrome, ekransız): 20 saniyelik video 8-9 sn'de 3,8 MB, 60 saniyelik video 21 sn'de 9,0 MB.
- **MP4:** `film.js` dosyayı kendisi yazar: tek görüntü izi, dizin başta. Kare sırası değişirse ya da kare eksilirse dosya yazılmaz, sıradaki H.264 profili denenir.
- **Diskten açılan sayfa:** Tarayıcı oyunun görselleri çizilmiş tuvali vermez. Video görseller olmadan hazırlanır ve bu söylenir.
- **Bağlantı:** Yalnız örnek maçta vardır, çünkü başka bir maçın dosyası sitede değildir. `#sample=<işaret>&t=<saniye>&x=&y=&z=&u=` biçimindedir. İşaret maçın süresinden gelir. Örnek değiştirilirse eski bağlantılar maçı baştan açar.
- **Kısa telefon ekranı:** 700 px'ten kısa ekranlarda harita ve listeler daralır, oynat düğmesi görünür kalır. Yatay telefonda sayfa hâlâ kaydırılır.
- **Sınanmayan:** Videoyu Chrome çözüp sonuna kadar oynattı. Discord, telefon ve başka tarayıcılar denenmedi.
