# Open Replay

Squad maçını tarayıcıda, 2B harita üzerinde yeniden izle. Open Replay, oyunun kaydettiği `.replay` dosyasını okur. Kimin nereden geldiğini, çatışmaların nerede çıktığını ve maçın ne zaman döndüğünü gösterir.

**[Oynatıcıyı aç](https://thenoban.github.io/open-replay/?lang=tr)**

[English](../README.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

![Maç sırasında oynatıcı: harita, biletler, önemli anlar ve zaman çizgisi](player.png)

## Kullanım

1. Kaydını bul. Kayıtlar Windows'ta `%LOCALAPPDATA%\SquadGame\Saved\Demos` klasöründedir. Kaydın yoksa [aşağıya](#kayıt-almak) bak ya da **Örnek maçı izle** düğmesine bas.
2. Sayfayı aç, dosyayı seç ya da sayfaya bırak. Okuma birkaç saniye sürer.
3. Bir önemli ana tıkla ya da haritada bir asker seçip takip et.
4. Skor tablosundan, manga listesinden ya da seçili askerden **maç karnesini** aç, istersen resim olarak indir.
5. Maçın tamamını başkalarına küçük bir dosya olarak vermek için **Maçı paylaş** düğmesine bas.
6. Haritadaki kamera düğmesiyle **o anı** resim ya da en çok bir dakikalık video olarak indir. Örnek maçta o ana giden bir bağlantı da kopyalayabilirsin.

İnternetsiz kullanım için [`OpenReplay.html`](../OpenReplay.html) dosyasını indirip aç. Oynatıcının tamamı bu tek dosyadadır.

## Kayıt almak

- **Oyuncuysan:** oyunun Replay ayarlarında `Enable auto record multiplayer games` seçeneğini aç. Sunucunun da izin vermesi gerekir, bu izin varsayılan olarak kapalıdır.
- **Sunucu yöneticisiysen:** her maçı kaydetmek için `SquadGame/ServerConfig/Server.cfg` dosyasında `RecordDemos=true`, oyuncuların kayıt alabilmesi için `AllowPublicClientsToRecord=true` yaz. Sunucuyu yeniden başlat. `Demos` yetkisi olan bir yönetici `AdminDemoRec` ve `AdminDemoStop` komutlarını da kullanabilir. Kayıtlar sunucuda `SquadGame/Saved/Demos` klasöründedir.

Bu adımlar oyunun ayar dosyalarından ve sunucu sağlayıcılarının rehberlerinden derlendi, hepsi oyunda denenmedi. Bir rehbere göre `RecordDemos` kaydederken otomatik kaydı açık bir yönetici sunucuda olmalıdır.

Maçtaki herkes için tek kayıt yeter, çünkü küçük dosya olarak paylaşabilirsin. 343 MB'lık bir kayıt 5,7 MB'a indi. Skor, olaylar ve karneler aynı kalır, hareketler yaklaşık 35 cm sapabilir.

## Gizlilik

Dosya tarayıcında okunur, hiçbir yere yüklenmez. Hesap ve izleme yoktur. Sayfa yalnız seçtiğin dili saklar. Küçük maç dosyasında, kaydederken eklemediysen oyuncu adı yoktur. Oyuncu adları, Katmanlar menüsünden açana kadar gizlidir. Adları açsan bile karne resminde yalnız o oyuncunun ya da o manganın adları yazar.

## Sınırlar

- Squad 10.6.0 ve 10.7.1 ile sınandı. Başka sürümlerin kayıtları uyarıyla açılır, bazı bilgiler eksik ya da yanlış olabilir.
- Altı tam maç kaydıyla sınandı: Tallil Outskirts, Narva, Yehorivka, Al Basrah ve ikisi modlu bir Gorodok katmanı. Başka harita ve modlar denenmedi.
- Tam maçlar yalnız sunucu kayıtlarıyla sınandı. Oyuncunun kendi kaydında uzaktaki askerler eksik olabilir.
- Windows'ta Chrome ile sınandı. Dosya en çok 1 GiB olabilir.
- Haritalar ve simgeler oyundan gelir ve `assets` klasöründedir. Yalnız `OpenReplay.html` dosyasını indirirsen, görünmeleri için bu klasör dosyanın yanında olmalı. Mod haritalarının arka planı yoktur.
- Araç sis atıcısı ve havan sisi görünmez, çünkü kayıtta yoktur. Sis dairesinin büyüklüğü ölçüm değildir.
- Bazı değerler tahmindir ve ekranda öyle yazar. Sonuçları tek başına ban kanıtı olarak kullanma.

Yöntem ve ölçümler [teknik notlarda](teknik-notlar.tr.md). Dil ekleme ve geliştirme bilgisi [İngilizce sayfada](../README.md#add-a-language).

Kod [MIT](../LICENSE) lisanslıdır. `assets` klasöründeki görseller Offworld Industries'e aittir ve bu lisansa girmez. Bağımsız bir topluluk projesidir, Offworld Industries ile bağlantısı yoktur.
