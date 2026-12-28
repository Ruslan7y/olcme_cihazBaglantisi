# Kamera Yerleşim ve Kör Nokta Tespit Sistemi

Bina planından 3B model kurup içine güvenlik kameraları yerleştiren, her kameranın duvar engelli görüş alanını, kör noktaları, kapsama yüzdesini ve piksel yoğunluğunu (DORI) hesaplayan masaüstü uygulaması. Windows'ta tek bir `.exe` olarak çalışır.

## Hızlı başlangıç

1. Python 3.11+ kurun (kurulumda **Add python.exe to PATH** işaretli olsun).
2. Geliştirme modunda çalıştırmak için `run_dev.bat` dosyasına çift tıklayın.
3. EXE üretmek için `build.bat` dosyasına çift tıklayın. Çıktı `dist\KameraYerlesim.exe` olur.

Uygulama Windows 10/11'de hazır gelen Microsoft Edge WebView2 bileşenini kullanır. Eski bir sistemde açılmazsa Microsoft'un sitesinden "WebView2 Runtime" kurulmalıdır.

## Plan kaynakları (üç yol, aynı 3B model)

**AutoCAD (DWG/DXF).** DXF doğrudan okunur. DWG dosyaları için program, bilgisayarda kurulu olan ücretsiz **ODA File Converter**'ı arka planda çağırıp dosyayı DXF'e çevirir. Program dönüştürücüyü Program Files, kullanıcı programları ve Windows kayıt defterinde arar. Bulamazsa kurulum adımlarını gösterir; kurulumdan sonra **Tekrar dene** ile devam edilir ya da `ODAFileConverter.exe` elle seçilir. DWG, Türkçe karakterli yollardaki sorunları önlemek için geçici bir klasöre kopyalanıp çevrilir; çevrilemezse ODA'nın hata mesajı gösterilir. (ODA'nın ücretsiz sürümü üye olmayanlar için ticari olmayan kullanım içindir; ticari kullanımda AutoCAD'den DXF kaydetmek de bir seçenektir.) Seçilen yol `%APPDATA%\KameraYerlesim\settings.json` dosyasına kaydedilir. Katmanlar tek tek **Duvar**, **Çizgi** ya da **Gizli** olarak işaretlenir. "Duvar", "wall", "perde" ve "kolon" gibi adlar otomatik olarak duvar önerilir. Çizim birimi dosyadan okunur; dosyada yoksa tahmin edilir ve kullanıcı değiştirebilir.

**Fotoğraf + ölçü.** Planın ya da ölçülü krokinin fotoğrafı yüklenir. Planın 4 köşesine tıklanarak perspektif düzeltilir (homografi). Gerçek en-boy girilirse ölçek de aynı anda ayarlanır. Girilmezse bilinen bir duvarın iki ucuna tıklanıp gerçek uzunluğu yazılır. Duvarlar otomatik önerilir; kullanıcı bunları siler, düzeltir ya da elle çizer. Çizerken Shift dik açı verir, uçlar birbirine yapışır.

**Oda oda.** Plan yoksa ilk oda ölçüleriyle eklenir. Sonraki her oda ya da koridor, mevcut bir odanın duvarına tıklanarak o duvara bitişik eklenir. Aradaki kapı veya tam açık geçiş iki odada da boşluk olarak açılır. Her odaya fotoğraf eklenebilir; fotoğraflar rapora da girer. Ölçülen toplam dış ölçü girilirse, ölçü hataları birikip birikmediği kontrol edilir.

## Çizerek ölç ve ölçüm cihazları

"Oda oda" bölümündeki **Çizerek ölç** ile odanın kaba şekli fare, kalem ya da parmakla çizilir; program çizgileri dik açılara (isteğe bağlı 45°) oturtur. Sonra duvarlar sırayla ölçülür: her ölçüm turuncu yanan duvara yazılır ve sıradaki duvara geçilir. Ölçülmeyen duvarlar odanın kapanma koşulundan hesaplanır; örneğin dikdörtgen odada iki duvar, L odada dört duvar yeterlidir. Ölçüler kapanmıyorsa fark santimetre olarak gösterilir. Kapılar da aynı şekilde ölçülür: duvar başından kapıya mesafe, ardından kapı genişliği. Kaydedilen odalar sürüklenip bırakılınca komşu duvarlara hizalanır. Bir odadaki kapı, bitişik odanın duvarını da otomatik açar.

Ölçü dört yoldan gelebilir:

| Yol | Nerede çalışır | Cihazlar |
|---|---|---|
| Elle giriş | Her yerde | Her şerit metre / lazer metre. "3,45", "345 cm", "11' 4 1/2\"" anlaşılır. |
| Klavye modu (HID) | Windows, Android, iPad/iPhone, macOS | Ölçüyü klavye gibi yazan modeller (ör. bazı Leica DISTO modelleri). Cihaz işletim sisteminde klavye olarak eşleştirilir; ölçü kutusu hep odaktadır. |
| Bluetooth (masaüstü exe) | Windows 10/11 | Leica DISTO ve Bosch GLM/PLR profilleri hazır. Diğer BLE cihazlar: metin gönderiyorsa doğrudan, değilse bir kez "öğret" ile. |
| Web Bluetooth (site sürümü) | Chrome/Edge: Android, Windows, macOS (HTTPS gerekir) | Masaüstüyle aynı profiller ve öğrenme modu. iPhone/iPad tarayıcıları Bluetooth'a izin vermez; orada klavye modu kullanılır. |

**Öğrenme modu:** Protokolü bilinmeyen bir cihaz bağlanınca, kullanıcı birbirinden farklı üç mesafe ölçer ve her seferinde cihaz ekranındaki değeri yazar. Program üç ölçümün üçünü de veren biçimi (karakteristik, bayt konumu, veri tipi, ölçek) arar ve cihaz adına kaydeder; sonraki ölçümler otomatik gelir. Veriyi şifreli ya da yalnızca kendi uygulamasına özel komutla gönderen modellerde bu yöntem çalışmayabilir; o durumda klavye modu ya da elle giriş kullanılır.

Leica ve Bosch profilleri, kamuya açık BLE bilgilerine göre yazıldı (Leica: servis `3ab10100-…`, mesafe karakteristiği `3ab10101-…`, float32; Bosch: servis `02a6c0d0-…`, `C0 55 02 01 00 1A` komutuyla otomatik gönderim). Gerçek cihazla test edilmelidir.

## Kameralar

Kameralar üç kategoride toplanır: **Ev / iç mekân**, **Dış mekân** ve **Depo / işyeri**. Her modelin tipine göre bir ikonu ve 3B'de farklı bir gövdesi var: dome, bullet, turret, balıkgözü, PTZ ve küp. Depo kategorisinde raf arası için dikey "koridor modu" kamera da bulunuyor.

**Plana koy (C):** Fare gezdirilirken kameranın düşeceği yer yeşil bir hayaletle gösterilir. Duvara tıklanırsa kamera duvarın bakılan yüzüne monte edilir ve odaya dönük başlar; zemine tıklanırsa tavana asılır. Ardından fareyle yönü verilir. İç mekân kamerası bina dışına konursa program uyarır. Dış mekân kamerası eklenince binanın çevresindeki 6 m'lik şerit otomatik olarak analize katılır.

**Seçme, taşıma, çevirme:** Bir kameraya tıklanınca sağ üstte o kameranın **canlı görüntüsü** açılır (görüntüde diğer kameralar gizlenir). ⟲ ⟳ düğmeleri, klavyede ← → (Shift ile 15°) ya da görüntünün üzerinde sürükleme kamerayı sola/sağa çevirir; ▲ ▼ ve ↑ ↓ eğimi değiştirir. Görüntü ve kapsama haritası anında güncellenir. ⛶ görüntüyü büyütür. Kamerayı taşımak için 3B görünümde sürüklemek yeterli.

**Görüş alanı açıklaması:** Kamera panelinde seçili kameranın yatay açısının ne kadar genişlik gördüğü (5 m'de kaç metre), dikey açı ve eğimle yerde hangi mesafeler arasının görüldüğü (kameranın dibindeki görünmeyen bölge dahil) ve dört DORI seviyesinin mesafeleri yazar: Teşhis (yüz, kimlik), Tanıma (tanıdık kişi), Gözlem (ne yaptığı), Algılama (biri var mı).

**Gerçek değerler:** Varsayılan katalogdaki görüş açıları, çözünürlükler ve DORI mesafeleri Hikvision veri sayfalarından alındı (her modelin "Kaynak" satırında yazıyor). Katalogdan fiyat, DORI ve kaynak düzenlenebilir.

**İçeri gir (G):** Bina içinde göz hizasında (1,68 m, 1,80 m boyunda kişi) yürünür. WASD ya da oklarla yürünür, Shift ile koşulur, fareyle sürükleyerek bakılır; duvarlardan ve raflardan geçilmez. Ekranın altında "Burada sizi görenler: K2 (Tanıma)" ya da "Burası kör nokta" yazar. **K** tuşu, bakılan noktaya size dönük bir kamera koyar; yükseklik ve eğim kendiliğinden ayarlanır.

## Oda oda: dış hat ve iç duvarlar

1. **Dış hattı çiz ve ölç:** Evin ya da deponun çevresi tek parça halinde çizilip ölçülür. Ayrı odalar da çizilebilir; "Kaydet ve yanına yeni oda çiz" ile sıradaki oda mevcut odaların yanında çizilir ve kaydedilince en yakın komşu duvara kendiliğinden yapışır.
2. **İç duvarları ekle:** Bir duvara tıklanır; iç duvar karşı duvara kadar dik uzanır (önizlemede uzunluk görünür). Sonra yeri lazer metreyle ölçülür ("başlangıç köşesine uzaklık"). İsteğe bağlı olarak uzunluğu ve kapıları da ölçülerek girilir.
3. **Duvar seçimi:** Çizimde herhangi bir duvara ya da ölçü etiketine dokunmak o duvarı seçer; cihazdan gelen ölçü seçili duvara yazılır. "Ölçümden sonra sıradaki duvara geç" seçeneği açılıp kapatılabilir.

## Hesaplama yöntemi

1. **İzlenecek alan.** Plan 5–50 cm'lik hücrelere bölünür. Duvarlar ızgaraya işlenir. Morfolojik kapama (duvarları genişletip geri daraltma) ile dış duvardaki kapı ve yükleme kapısı boşlukları belirli bir genişliğe kadar (varsayılan 6 m) kapatılır, sonra dışarıdan "su doldurma" (flood fill) yapılır. Duvar katmanındaki kolon boyutundaki (≤1,2 m), 75 cm'den ince ya da raf katmanındaki kapalı şekiller dolu engel sayılır; içleri izlenecek alana girmez ve görüşü keser. Koridor da olabilecek 0,75–1,5 m genişliğindeki şekiller varsayılan olarak oda sayılır ve plan panelinde "Oda mı, engel mi?" diye sorulur. Ulaşılamayan hücreler binanın içidir. Çift çizgili duvarların arasındaki dar şeritler morfolojik açma işlemiyle alandan çıkarılır. Oda oda kurulumda iç alan doğrudan odalardır.
2. **3B görüş.** Bir nokta, kameranın gerçek üç boyutlu görüş piramidinin (yatay + dikey açı, eğim) içindeyse, menzildeyse ve arada engel yoksa görülür. Lens eşit mesafeli (f-theta) modelle hesaplanır. Tam boy duvar görüşü keser; kapı üstü (lento), pencere altı (parapet), raf ve yüksek eşya yalnız arkasındaki bölümü gizler; cam kesmez.
3. **Kameranın altı.** Hemen alttaki görülmeyen bölge aynı hesabın içindedir (hedef yüksekliği varsayılan 1 m).
4. **Piksel yoğunluğu (px/m).** px/m = odak (piksel) / eğik mesafe. Modelin üretici DORI değerleri varsa odak bu değerlerden kalibre edilir: geniş açılı lenslerde görüntü merkezindeki çözünürlük, yatay açıdan hesaplanandan yaklaşık %30 yüksektir; üreticiler DORI'yi merkez için verir. DORI değeri yoksa odak = yatay çözünürlük / (2 · tan(yatay açı/2)). Her hücre EN 62676-4 DORI seviyelerine göre renklendirilir: Teşhis ≥250, Tanıma ≥125, Gözlem ≥62, Algılama ≥25 px/m. Hiçbir kameranın görmediği hücreler kör noktadır (kırmızı).
5. **Optimizasyon (Optimize et).** Hedef: en düşük maliyetle en az kör nokta. Duvar boyunca her ~1,5 m'de aday nokta (balıkgözü için tavanda ızgara) alınır; her noktada tek bir 360° görünürlük taraması yapılır, her model ve 13 yön (duvara dik ±90°, 15°'de bir) bu taramadan süzülür. Maliyet = kamera fiyatı + kamera başına kurulum. Seçim, "yeni görülen alan / maliyet" oranına göre tembel açgözlü (lazy greedy) ağırlıklı küme örtmeyle yapılır; bütçe ve kamera sınırı uygulanır. Hedefe ulaşınca katkısı gereksiz kalan kameralar budanır, sonra her kamera için 2 m içindeki konum, yön ve daha ucuz model denenerek yerel iyileştirme yapılır. "Otomatik" model seçiminde aday modeller seçili kategori sekmesinden (Ev / Depo) gelir; dış çevre açıksa dış mekân modelleri de katılır. Fiyatlar tahminidir, katalogdan kendi fiyatlarınızı girin.

## Saha kuralları (gerçek kurulum sorunları)

- **Mahremiyet:** Adı WC, tuvalet, banyo, duş, soyunma (4 dilde) olan alanlar izlenmez, mor gösterilir. Onları gören kamera denetimde hata olur; optimizasyon bu yönleri hiç seçmez.
- **Girişlerde yüz tanımlama:** Dış kapılar oda çiziminden otomatik bulunur; AutoCAD planında "Giriş ekle" ile işaretlenir. Her girişin bir "içeri yönü" vardır (dış kapılarda otomatik, elle eklenende ikinci tıkla); kamera yüzü en çok 45° yandan görmelidir, arkadan gören kamera sayılmaz. Yüz ve plaka kararlarında piksel yoğunluğu, üretici DORI değeri ile geometrik hesabın küçük olanından hesaplanır. Girişin 1 m çevresinin en az yarısı hem ≥250 px/m (EN 62676-4 Teşhis) hem de en çok 30° dikey açıyla görülmelidir (Hikvision DeepinView yüz tanıma kılavuzu: yüz aşağı/yukarı < 30°, önerilen 10–20°). Yukarıdan bakan kamera çözünürlüğü yetse bile başın tepesini görür; bu durumda liste "kamera çok yukarıdan bakıyor" der. Alçak montajda optimizasyon girişlere ek ağırlık verir; yüksek montajda (depo) ya da giriş yine tanımlanmıyorsa "Optimize et" ve "✨" girişe ~2,7 m yükseklikte ayrı bir yüz kamerası ekler.
- **Raflar ve dolu engeller:** "＋ Raf çiz" ile rafın iki ucuna tıklanır (derinlik ve yükseklik girilir; eksene yakın çizim eksene oturur). Raf görüşü keser ve kapsama alanından düşülür; 3B görünümde dikme, kiriş ve paletli kolilerle çizilir. Raf, tavanı geçmeyecek şekilde kırpılır ve tam yükseklikte engel sayılır (yerdeki kişi için güvenli taraf). AutoCAD planında raf katmanını "Duvar / engel" yapmak da aynı işi görür.
- **Yüksek montaj (depo):** Otomatik eğim montaj yüksekliğine göre hesaplanır: görüntünün üst kenarı istenen seviyenin bittiği mesafeye bakar, böylece kameranın altında kör halka kalmaz. Elle konan kameralarda altında başka kameranın görmediği ≥2 m² alan kalırsa denetim önerilen eğimi yazar. Örnek depoda (9 m tavan, 8 m montaj) bu düzeltmeyle kapsama %87,4'ten %96,1'e çıktı.
- **Gece görüşü:** Her modelin IR / beyaz ışık menzili veri sayfasından alındı. "Gece görüşüyle analiz et" açılınca kamera menzili bu değerle sınırlanır; denetim gece kapsamasını ayrıca hesaplar.
- **Karşı ışık:** Görüntüsünün orta yarısında pencere ya da dış kapı olan kameralar uyarı alır (gündüz siluet riski); optimizasyon bu yönlere %25 maliyet cezası verir.
- **Montaj yüksekliği:** İç mekânda 2,4 m, dış mekânda 3 m altındaki kameralar (sabotaj riski) uyarı alır.
- **Gereksiz kamera:** Tek başına 1 m²'den az alan gören kamera (girişi korumuyorsa) "çıkarılabilir" diye işaretlenir.

## Kablo güzergâhı ve altyapı

- **Kabin:** Varsayılan olarak toplam kablo boyunu en aza indiren duvar dibi konumu otomatik seçilir; istenirse elle seçilir.
- **Güzergâh:** Plan, 0,25–1 m'lik bir güzergâh ızgarasına çevrilir. Kablolar tavan seviyesinde, dik açılarla, tercihen duvar diplerindeki kanal/tava boyunca gider. Duvar geçişi (delik), dönüş ve dış mekân boruları ek maliyet sayılır. Kablolar en uzaktan başlayarak çekilir ve kullanılmış hatlar ucuzlatılır, böylece ortak ana tava oluşur. 3B'de ve rapordaki planda mavi çizilir; kalınlık kablo sayısını gösterir.
- **Uzunluk:** Kalıcı hat = yatay güzergâh (+%5) + tavana çıkış ve iniş + servis payları (kabinde 2 m, kamerada 0,5 m). ANSI/TIA-568'e göre kalıcı hat ≤ 90 m, yama kablolarıyla kanal ≤ 100 m. Aşan hatlar kırmızı çizilir; güzergâh üzerine her ~70 m'de ara PoE switch önerilir (zincirlenir).
- **Optimizasyonda kablo:** Her aday konumun kabine güzergâh mesafesi hesaplanır; maliyete kablo + kanal + işçilik ve 90 m'yi aşarsa ara switch eklenir. Böylece kabine yakın, kablosu kısa yerleşimler tercih edilir.
- **Cihaz seçimi (veri sayfası değerleri):** NVR, kanal sayısı, gelen bant genişliği (Σ bit hızı) ve disk yuvası × 16 TB yetecek en küçük Hikvision K serisi modelden seçilir (DS-7608NXI-K1/8P, DS-7616NXI-K2/16P, DS-7732NXI-K4/16P). Disk: (Σ Mbps × 3600 × saat × gün × kayıt oranı) / 8 / 10⁶ TB + %10, en az disk sayısıyla. PoE: kameraların veri sayfasındaki en yüksek tüketimleri; NVR'nin port ve PoE bütçesini aşanlar kabinde ek PoE switch'e. UPS yaklaşık değerdir.
- **Teklif:** Kameralar, NVR, disk, switch, UPS, Cat6 kutu, kanal/tava, işçilik, RJ45, duvar geçişi ve montaj kalemleri; birim fiyatlar tahminidir ve "Birim fiyatlar"dan değiştirilir.

## Senaryo karşılaştırma

Analiz → "📊 3 senaryoyu karşılaştır" üç yerleşimi sıfırdan hesaplar: **Ekonomik** (%90 kapsama, en ucuz modeller), **Dengeli** (%95) ve **Yüksek güvenlik** (%99, tanıma seviyesi ≥125 px/m, yalnız 4MP ve üstü). Her biri için kamera sayısı, kapsama, tanıma seviyesi, kör nokta, gece kapsaması, girişte yüz tanımlama, plaka okuma, kablo boyu, NVR/disk ve toplam teklif yan yana gösterilir; "Uygula" seçilen senaryoyu projeye aktarır.

## Plaka okuma (ANPR)

"＋ Plaka noktası": önce plakanın duracağı noktaya, sonra aracın gidiş yönüne tıklanır. Hikvision ANPR kurulum kılavuzlarına göre plaka genişliği en az 130 px (52 cm plaka için ≈250 px/m), plakaya bakış doğrusu ile araç yönü arasındaki yatay açı ve dikey açı en çok 30° olmalıdır; gece analizinde plaka IR menzili içinde olmalıdır. Her nokta için hangi kameranın okuduğu ya da neden okuyamadığı (piksel, açı, görüş alanı, duvar) yazılır. "✨" ya da "Optimize et", okunamayan noktaya aracın önünde/arkasında ±25° içinde, kablo dahil en ucuz uygun kamerayı ekler (plaka dışarıdaysa dış mekân modeli).

## Sahadan fotoğrafla karşılaştırma

Kamera panelinde "📷 Sahadan fotoğraf ekle" ile keşifte kamera noktasından çekilen fotoğraf eklenir. Canlı görüntüde "Model ↔ Saha fotoğrafı" kaydırıcısıyla iki görüntü üst üste karşılaştırılır (yön ve eğim buna göre ince ayarlanır). Raporun "Kamera görüntüleri" bölümünde her kameranın 3B modelden hesaplanan görüntüsü ve varsa saha fotoğrafı yan yana yer alır.

## Çok katlı binalar

Üst bardaki "＋ Kat" yeni kat ekler (isteğe bağlı olarak bulunduğu katın planını kameralar hariç kopyalar). Her katın planı, kameraları, girişleri ve plaka noktaları ayrıdır; kat seçiciyle geçilir. NVR kabini seçilen kattadır; diğer katların kabloları aynı noktadaki dikey kablo şaftından gelir ve kat yüksekliği farkı hatta eklenir. Kayıt cihazı, disk, PoE, UPS ve teklif tüm binaya göre hesaplanır; denetim diğer katların kapsama, mahremiyet, giriş ve plaka sonuçlarını da listeler. "🏢 Bina" görünümü katları kat yüksekliğine göre üst üste, kapsama haritaları, kameralar ve kablo şaftıyla gösterir. Rapor her kat için ayrı kapsama planı içerir.

## 3B görünüm

Gerçekçi ışık (gökyüzü, güneş, gölgeler, ton eşleme), odalarda parke, banyo/WC/mutfakta seramik, AutoCAD planlarında beton zemin, dışarıda çim; kapılarda ahşap kanat ve kasa, pencerelerde PVC doğrama ve cam. "Gece görüşüyle analiz et" açıkken sahne gece görünümüne geçer.

## Proje denetimi ve rapor

Rapor sekmesindeki denetim listesi kapsama, girişler, mahremiyet, kablo boyu, NVR bant genişliği, kayıt süresi, PoE bütçesi, gece kapsaması, karşı ışık, montaj yüksekliği ve gereksiz kameraları kontrol eder (✓ / ! / ✕). Bir maddeye tıklamak ilgili kamerayı seçer.

"📄 Rapor oluştur" tek bir HTML dosyası üretir: özet kartlar, kapsama haritası (kablo tavaları, girişler, ara switch'ler dahil), 3B görüntü, kamera tablosu, proje denetimi, altyapı, kamera kablo listesi ve teklif. Tarayıcıda "Yazdır → PDF olarak kaydet" ile PDF alınır. Seçili dil rapora da uygulanır.

## Yenilikler (Aralık 2026)

- **Kolay başlangıç:** hazır ev planları, "Kameraları benim için yerleştir" (ekonomik / dengeli / en az kör nokta), geri al – yinele (Ctrl+Z / Ctrl+Y), otomatik kayıt ve yarım kalan işi geri açma, "Farklı kaydet".
- **AutoCAD okuyucu:** çizim birimi duvar kalınlığı ve kapı yaylarından doğrulanır; bir dosyada birden fazla çizim varsa hangisinin kat planı olduğu sorulur; kapı ve pencereler tanınır. Her çizim farklı çizildiği için sonucu ölçüyle karşılaştırın.
- **Katlar ve merdiven:** gerçek basamaklı merdiven, üst katta döşeme boşluğu, yürürken kattan kata çıkma. Özel bölge işaretlenen yeri kameralar izlemez.
- **Gezinti:** 1,35 m/sn yürüme (Shift: 2,4), adım ve metre sayacı.
- **Eşya:** 30'dan fazla eşya, otomatik döşeme; yüksek eşyalar kapsama hesabına girer. "Dış görünüm" çatı, cephe ve bahçeyi gösterir.

Bilinen sınır: açık kapı kanadının görüşü kapatması kapsama hesabına girmez; kamerayı kapı kanadının arkasına koymayın.

## Telefon, güvenlik testleri ve montaj föyü
- **📱 Telefonla dene (Akıllı ev sekmesi):** ışık, perde, kilit, ısı, hazır ayarlar, senaryolar, kamera görüntüleri ve bildirimler. Örnek ekrandır, gerçek cihaza bağlı değildir.
- **🕵️ Gizli yol testi (Analiz):** dış kapıdan her odaya, kameralara en az görünen yolu bulur (10 cm ızgara, Dijkstra). 2 sn'den kısa görülme "yakalandı" sayılmaz. Pencereden giriş ve gece aydınlatması ayrıca hesaba katılmaz.
- **🔧 Kamera arızası testi:** her kamera tek tek bozulsa kaybolacak alanı ve girişte yüz tanımanın bozulup bozulmayacağını gösterir.
- **🚪 Açık kapı testi:** bütün kapı kanatları 70° açıkken kapsama ne olur? Otomatik yerleşim kapı kanatlarını hesaba katmaz; sonucu bu testle kontrol edin.
- **🧰 Montaj föyü (Rapor):** her kamera için yer, yükseklik, eğim, yön, kablo, NVR portu, IP adresi ve kontrol kutuları.

## Telefon uygulaması: Kamera Ölçü

Sahada telefonla ölçü alınır, plan aynı anda bilgisayarda oluşur. Aynı projeye birden fazla kişi bağlanabilir.

**Kurulum (Android 8 ve üstü):** Programda üst çubuktaki **📱 Telefon bağla** → **Bağlantıyı aç** denir. Çıkan QR kod telefonun kamerasıyla okutulur, açılan sayfadan uygulama indirilip kurulur (telefon "bilinmeyen kaynak" izni ister). Sonra **Uygulamada aç** denir ve bilgisayardan onaylanır. iPhone ve iPad'de aynı sayfadaki **Tarayıcıda devam et** kullanılır.

| Ekran | Ne yapılır |
|---|---|
| Plan | Oda parmakla çizilir, duvara dokunulup ölçülür. Ölçü alınınca sıradaki duvara geçilir. **Kapı, Pencere, Merdiven** düğmesine basılıp plana dokunulur; eklenen parça parmakla sürüklenir. Tavan yüksekliği ve yeni kat da buradan girilir. |
| Fotoğraf | Fotoğrafın üzerine ölçü çizgisi ve not konur. **Duvara kapla** ile duvarın dört köşesi işaretlenir; duvar 3B evde fotoğraftaki hâliyle görünür, kapı ve pencerelerin yeri fotoğraftan hesaplanır (tahmini, "≈" ile gösterilir). |
| Fotoğraftan oda | Fotoğrafta en, boy ve yükseklik ölçülür, **Bu ölçülerden 3B oda yap** denir. Oda düz duvarlarla oluşur; fotoğraf duvarlara gerilmez, yalnız odaya bağlı kalır. |
| Eşya, renk, zemin | **Eşya** ile katalogdan masa, sandalye, dolap vb. seçilip plana konur; sürüklenir, döndürülür, çoğaltılır, ölçüsü değiştirilir. **Renk, zemin** ile duvar rengi ve zemin seçilir. Hepsi bilgisayarla iki yönlü eşitlenir. |
| 3B | Ev dışarıdan gösterilir ya da içinde yürünür. |
| Ekip | Kim bağlı, kim ne yapabilir. |

- **Ölçü kaynakları:** Bluetooth metre (Leica DISTO, Bosch GLM; diğerleri "öğret" ile), klavye gibi yazan metre, elle yazma ve **deneme cihazı**. Deneme cihazında ilk değeri siz verirsiniz, sonrakiler buna yakın üretilir. Bunlar gerçek ölçü değildir; planda mor görünür, raporda uyarı olarak yazılır.
- **Çok kişi:** iki kişi aynı duvarı 1 cm'den fazla farklı ölçerse duvar kırmızı olur ve doğru ölçü seçtirilir. Kimin hangi duvarda olduğu canlı görünür. Yeni telefonlar bilgisayardan onaylanır; "yalnız izlesin" denebilir ya da çıkarılabilir.
- **Bağlantı koparsa** ölçüler telefonda bekler, bağlantı gelince gönderilir.
- **Gizlilik:** ölçü ve fotoğraflar cihazda şifrelenir (NaCl secretbox). Anahtar yalnız QR kodun içindedir, sunucuya gitmez. Proje dosyasına anahtar yazılmaz.
- **Uzaktan bağlantı:** telefon başka bir ağdaysa küçük bir sunucu gerekir: [SUNUCU.md](SUNUCU.md).
- **Uygulamayı derlemek:** `android/derle.sh` (Gradle gerekmez).

## Akıllı ev (Zigbee)

- **Tasarım:** oda türlerine göre aydınlatma modülü, hareket, kapı/pencere, duman, su, sıcaklık sensörleri, siren, kilit, perde, termostat, dış sensör ve merkez yerleştirir. Hepsi sürüklenip silinebilir, elle eklenebilir.
- **Ürünler:** değerler üretici / satıcı sayfalarından alınmıştır (`web/js/smart.js` içinde her ürünün kaynak adresi vardır). Şirket başka marka kullanıyorsa fiyat listesindeki ✎ ile değiştirilir.
- **Fiyat:** katalogda akıllı ev fiyatı YOKTUR. Şirket listesi elle, CSV dosyasından ya da Excel'den yapıştırılarak girilir ve bilgisayarda saklanır. Girilmeyen ürün teklifte "fiyat girilmedi" yazar ve toplama katılmaz.
- **Ağ hesabı:** L = 20·log10(d) + 40,2 dB (2,44 GHz) + geçilen her iç duvar 8 dB + kat döşemesi 15 dB. Sınır 81 dB; bu, üreticinin "iç mekânda 30 m" beyanının ITU-R P.1238 konut modelindeki karşılığıdır. Duvar ve döşeme değerleri tipiktir; betonarme perde duvarda kayıp daha yüksektir. Kurulumdan önce sahada ölçülmelidir.
- **Canlı senaryolar:** kişi duvarlardan ve eşyalardan kaçınarak yürür; hareket sensörü ve kameralar onu gerçek menzil, açı ve duvar hesabıyla gördüğü anda tepki verir. Eksik cihaz varsa adım sarı yazılır ve ne gerektiği söylenir. Olaylar arasındaki süreler anlatım içindir, ölçülmüş gecikme değildir.
- **Teklif:** müşteri bilgisi, indirim ve KDV (varsayılan %20, değiştirilebilir). Kamera ve altyapı fiyatları tahminidir.

## Testler

`node tests/geometri_test.mjs` (görüş hesabını bağımsız yöntemle 200.000 rastgele durumda karşılaştırır) ve `node tests/akilli_ev_test.mjs` (ağ hesabı, yürüme yolu).
- `node tests/telefon_test.mjs`: aynı anda çok kişi, bağlantı kopması, çakışma, onay ve yetki (gerçek sunucuyla).
- `node tests/guvenlik_test.mjs`: gizli yol, kapı kanadı, IP planı ve telefon hazır ayarları.

## Klasör yapısı

```
app.py               masaüstü giriş noktası (pywebview penceresi, Python API)
core/dxf_loader.py   DXF okuma: blokları açma, yay/eğri düzleştirme, birim, katman önerisi
core/converter.py    ODA File Converter bulma ve DWG -> DXF
core/settings.py     kullanıcı ayarları
core/ble.py          Bluetooth lazer metre bağlantısı (bleak)
core/relay.py        telefon bağlantı sunucusu (programın içinde ya da tek başına)
android/             Android uygulamasının kabuğu ve derleme betiği
core/meas_parse.py   ölçü ayrıştırma, cihaz profilleri, öğrenme modu
web/                 arayüz (HTML + JavaScript + three.js) - site sürümünde aynen kullanılır
  js/geometry.js     görüş çokgeni, homografi, px/m, montaj bandı
  js/coverage.js     ızgara, iç alan, kapsama ve DORI haritası
  js/autoplace.js    otomatik yerleştirme
  js/viewer3d.js     3B sahne, kameralar, kamera önizlemesi
  js/photoSource.js  fotoğraf + ölçü editörü ve duvar algılama
  js/roomsSource.js  oda oda kurulum editörü (dikdörtgen ve çokgen odalar)
  js/sketchMeasure.js çizerek ölç editörü
  js/measure.js      ölçüm cihazı merkezi, Web Bluetooth, öğrenme modu
  js/sync/           ortak belge, şifreli canlı bağlantı
  js/teamui.js       "Telefon bağla" ekranı ve eşitleme
  js/phototex.js     fotoğraftan duvar ve zemin kaplama
  mobile/            telefon ekranları
  js/report.js       malzeme listesi ve rapor
samples/             örnek DXF'ler (basit ofis, 32x20 m depo + ofis) ve üretici betikler
```

## Site sürümü

Bütün hesaplar tarayıcıda (JavaScript) yapıldığı için `web/` klasörü doğrudan bir web sunucusuna konabilir. `bridge.js` masaüstünde Python'u, tarayıcıda ise tarayıcı içi karşılıklarını (indirme, dosya seçme, localStorage) kullanır. Sitede eksik kalan tek parça DWG/DXF okumadır. Bunun için `core/dxf_loader.py` küçük bir sunucu servisine (ör. FastAPI) bağlanacak. Web önizlemesinde "Plan aç" şimdilik örnek planı yükler.

## Sınırlar

Araç öneri üretir, keşfin yerine geçmez. Mobilya, raf, cam, aydınlatma ve kolonlar planda yoksa hesaba girmez. Otomatik duvar algılama yatay ve dikey duvarlarda iyi çalışır; eğik duvarlar elle çizilmelidir. Kablo ve depolama değerleri kaba tahmindir.
