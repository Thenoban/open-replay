# Open Replay

Squad maçını tarayıcıda, 2B harita üzerinde yeniden izle. Open Replay, oyunun kaydettiği `.replay` dosyasını okur. Kimin nereden geldiğini, çatışmaların nerede çıktığını ve maçın ne zaman döndüğünü gösterir.

**[Oynatıcıyı aç](https://thenoban.github.io/open-replay/?lang=tr)**

[English](../README.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

![Maç sırasında oynatıcı: harita, biletler, önemli anlar ve zaman çizgisi](player.png)

## Kullanım

1. Kaydını bul. Windows'ta oyun kayıtları `%LOCALAPPDATA%\SquadGame\Saved\Demos` klasörüne yazar.
2. Sayfayı aç, dosyayı seç ya da sayfaya bırak. Okuma birkaç saniye sürer.
3. Bir önemli ana tıkla ya da haritada bir asker seçip takip et.

İnternetsiz kullanım için [`OpenReplay.html`](../OpenReplay.html) dosyasını indirip aç. Oynatıcının tamamı bu tek dosyadadır.

## Gizlilik

Dosya tarayıcında okunur, hiçbir yere yüklenmez. Hesap ve izleme yoktur. Sayfa yalnız seçtiğin dili saklar. Oyuncu adları, Katmanlar menüsünden açana kadar gizlidir.

## Sınırlar

- Squad 10.6.0 ve 10.7.1 ile sınandı. Başka sürümlerin kayıtları uyarıyla açılır, bazı bilgiler eksik ya da yanlış olabilir.
- Dört tam maç kaydıyla sınandı: Tallil Outskirts, Narva ve ikisi modlu bir Gorodok katmanı. Başka harita ve modlar denenmedi.
- Windows'ta Chrome ile sınandı. Dosya en çok 512 MiB olabilir.
- Oyunun haritalarını ve simgelerini içermez, çünkü bunlar oyuna aittir. Sayfanın yanında bunları taşıyan bir `assets` klasörü varsa kendiliğinden kullanır. Oyunun haritaları için kendi görüntünü de yükleyebilirsin.
- Araç sis atıcısı ve havan sisi görünmez, çünkü kayıtta yoktur. Sis dairesinin büyüklüğü ölçüm değildir.
- Bazı değerler tahmindir ve ekranda öyle yazar. Sonuçları tek başına ban kanıtı olarak kullanma.

Yöntem ve ölçümler [teknik notlarda](teknik-notlar.tr.md). Dil ekleme ve geliştirme bilgisi [İngilizce sayfada](../README.md#add-a-language).

[MIT](../LICENSE) lisanslıdır. Bağımsız bir topluluk projesidir, Offworld Industries ile bağlantısı yoktur.
