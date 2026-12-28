// Yeni bölümlerin çevirileri: Türkçe | English | Русский | Azərbaycanca
import { DEVICES } from './smart.js';
const R = `
📱 Telefonla dene|📱 Try with the phone|📱 Попробовать с телефона|📱 Telefonla sına
Güvenlik testleri|Security tests|Проверки безопасности|Təhlükəsizlik testləri
Yerleşimi zorlar: kameralara yakalanmadan içeri girilebiliyor mu, bir kamera bozulursa ya da kapılar açık kalırsa ne kaybolur?|Stress-tests the layout: can someone get in unseen, and what is lost if a camera fails or doors stay open?|Проверяет размещение: можно ли войти незамеченным и что потеряется при отказе камеры или открытых дверях?|Yerləşimi sınayır: kameralara görünmədən içəri girmək olurmu, kamera xarab olsa və ya qapılar açıq qalsa nə itir?
🕵️ Gizli yol testi|🕵️ Hidden path test|🕵️ Проверка скрытого пути|🕵️ Gizli yol testi
🔧 Kamera arızası testi|🔧 Camera failure test|🔧 Проверка отказа камеры|🔧 Kamera nasazlığı testi
🚪 Açık kapı testi|🚪 Open door test|🚪 Проверка открытых дверей|🚪 Açıq qapı testi
🧰 Montaj föyü (kurulum ekibi için)|🧰 Installation sheet (for the crew)|🧰 Монтажный лист (для бригады)|🧰 Quraşdırma vərəqi (komanda üçün)
Montaj föyü|Installation sheet|Монтажный лист|Quraşdırma vərəqi
Hedef oda|Target room|Комната|Hədəf otaq
Görülme|Seen for|Видно|Görünmə
Görülme süresi|Time in view|Время в кадре|Görünmə müddəti
Yol|Path|Путь|Yol
Sonuç|Result|Результат|Nəticə
yakalanır|caught|будет замечен|tutulur
çok kısa görünür|seen too briefly|виден слишком мало|çox qısa görünür
hiç görünmeden girilir|gets in unseen|войдёт незамеченным|görünmədən girilir
ulaşılamıyor|unreachable|недоступно|çatılmır
✓ yakalanır|✓ caught|✓ будет замечен|✓ tutulur
! çok kısa görünür|! seen too briefly|! виден слишком мало|! çox qısa görünür
✕ hiç görünmeden girilir|✕ gets in unseen|✕ войдёт незамеченным|✕ görünmədən girilir
✓ Hiçbir odaya kameralara yakalanmadan girilemiyor.|✓ No room can be reached without being caught.|✓ Ни в одну комнату нельзя попасть незамеченным.|✓ Heç bir otağa kameralara tutulmadan girmək olmur.
Satıra basınca yol 3B görünümde çizilir. Yeşil: kamera görüyor, kırmızı: görmüyor, turuncu nokta: ilk görüldüğü yer.|Click a row to draw the path in 3D. Green: seen, red: not seen, orange dot: first seen.|Нажмите строку, чтобы показать путь в 3D. Зелёный: видно, красный: не видно, оранжевая точка: где впервые замечен.|Sətrə basanda yol 3D görünüşdə çəkilir. Yaşıl: görünür, qırmızı: görünmür, narıncı nöqtə: ilk göründüyü yer.
Yolu kaldır|Remove path|Убрать путь|Yolu sil
Kaybolan alan|Area lost|Потерянная площадь|İtən sahə
Kalan kapsama|Remaining coverage|Остаётся покрытие|Qalan əhatə
Göster|Show|Показать|Göstər
Geri al|Undo|Вернуть|Geri al
girişte yüz tanınmaz|no face ID at entrance|лицо на входе не распознать|girişdə üz tanınmır
Kaybolan alan: yalnız bu kameranın gördüğü yer. "Göster" haritayı o kamera yokmuş gibi çizer; projeyi değiştirmez.|Area lost: seen only by this camera. "Show" draws the map without it; the project is unchanged.|Потерянная площадь: видна только этой камере. «Показать» рисует карту без неё; проект не меняется.|İtən sahə: yalnız bu kameranın gördüyü yer. "Göstər" xəritəni o kamerasız çəkir; layihə dəyişmir.
Kapıların gizlediği|Hidden by doors|Закрыто дверями|Qapıların gizlətdiyi
Kendi alanı|Own area|Своя площадь|Öz sahəsi
Normal haritaya dön|Back to normal map|Обычная карта|Adi xəritəyə qayıt
Açık kapı haritasını göster|Show open-door map|Карта с открытыми дверями|Açıq qapı xəritəsini göstər
Evim|My home|Мой дом|Evim
Bildirimler|Alerts|Уведомления|Bildirişlər
Kilitli|Locked|Закрыто|Kilidli
Açık|Unlocked|Открыто|Açıq
Alarm|Alarm|Сигнализация|Siqnalizasiya
Kurulu|Armed|Включена|Qurulub
Kapalı|Off|Выключена|Söndürülüb
Görünüm|View|Вид|Görünüş
Gece|Night|Ночь|Gecə
Gündüz|Day|День|Gündüz
Hazır ayarlar|Presets|Готовые режимы|Hazır rejimlər
Senaryoyu dene|Try a scenario|Запустить сценарий|Ssenarini sına
Işıklar|Lights|Свет|İşıqlar
Perdeler|Curtains|Шторы|Pərdələr
Hepsini aç|All on|Включить всё|Hamısını yandır
Hepsini kapat|All off|Выключить всё|Hamısını söndür
Film|Movie|Кино|Film
Uyku|Sleep|Сон|Yuxu
Temizle|Clear|Очистить|Təmizlə
Canlı görüntüye bak|Open live view|Открыть камеру|Canlı görüntüyə bax
‹ Bütün kameralar|‹ All cameras|‹ Все камеры|‹ Bütün kameralar
Güvenlik alarmı|Security alarm|Охранная тревога|Təhlükəsizlik siqnalı
Duman alarmı|Smoke alarm|Дымовая тревога|Tüstü siqnalı
Örnek ekran · gerçek cihaza bağlı değildir|Demo screen · not connected to real devices|Демо-экран · не подключён к устройствам|Nümunə ekran · real cihaza qoşulmayıb
Görüntüler 3B modelden hesaplanır; senaryo sırasında yürüyen kişi de görünür.|Images are computed from the 3D model; the person walking in a scenario is visible too.|Изображения рассчитаны по 3D-модели; в сценарии виден и идущий человек.|Görüntülər 3D modeldən hesablanır; ssenaridə yeriyən şəxs də görünür.
Bildirim yok. Hırsız, duman ya da su kaçağı senaryosunu başlatın.|No alerts. Start the burglar, smoke or leak scenario.|Нет уведомлений. Запустите сценарий взлома, дыма или утечки.|Bildiriş yoxdur. Oğru, tüstü və ya su sızması ssenarisini başladın.
Kurulum ekibinin sahada elinde tutacağı liste hazırlanır.|Creates the sheet the crew carries on site.|Создаёт лист для бригады на объекте.|Komandanın sahədə istifadə edəcəyi vərəq hazırlanır.
Kamera ağının ilk üç bölümü|First three parts of the camera network|Первые три части адреса сети камер|Kamera şəbəkəsinin ilk üç hissəsi
Kurulumu yapacak kişi (isteğe bağlı)|Installer (optional)|Монтажник (необязательно)|Quraşdıran şəxs (istəyə bağlı)
Hazırla|Create|Создать|Hazırla
Kamera yerleri|Camera positions|Расположение камер|Kamera yerləri
Kayıt cihazı|Recorder|Регистратор|Qeyd cihazı
IP adresi|IP address|IP-адрес|IP ünvanı
Eğim (aşağı)|Tilt (down)|Наклон (вниз)|Meyl (aşağı)
Yön (plan, sağ = 0°)|Direction (plan, right = 0°)|Направление (план, вправо = 0°)|İstiqamət (plan, sağ = 0°)
NVR portu|NVR port|Порт NVR|NVR portu
Seri no|Serial no.|Серийный №|Seriya №
Takıldı|Mounted|Установлена|Quraşdırıldı
Yön ayarlandı|Aimed|Направлена|İstiqamət verildi
Kablo testi|Cable test|Тест кабеля|Kabel testi
Görüntü geldi|Image OK|Есть изображение|Görüntü gəldi
Şifre değiştirildi|Password changed|Пароль изменён|Şifrə dəyişdirildi
Gece kontrolü|Night check|Проверка ночью|Gecə yoxlaması
Dolap takıldı|Cabinet mounted|Шкаф установлен|Şkaf quraşdırıldı
Disk tanındı|Disk detected|Диск определён|Disk tanındı
Saat ayarlandı|Clock set|Время настроено|Saat quruldu
Kayıt başladı|Recording started|Запись идёт|Qeyd başladı
Kurulumu yapan / imza|Installed by / signature|Монтажник / подпись|Quraşdıran / imza
Teslim alan / imza|Received by / signature|Принял / подпись|Təhvil alan / imza
Yer|Position|Место|Yer
IP adresleri öneridir; modemde bu aralık kullanılıyorsa başka bir aralık seçin. Şifreleri bu kâğıda yazmayın.|IP addresses are suggestions; pick another range if the router already uses this one. Do not write passwords on this sheet.|IP-адреса предложены; если диапазон занят, выберите другой. Не пишите пароли на этом листе.|IP ünvanları təklifdir; modemdə bu aralıq istifadə olunursa başqasını seçin. Şifrələri bu vərəqə yazmayın.
Akıllı ev|Smart home|Умный дом|Ağıllı ev
Eşya|Furniture|Мебель|Əşya
Kamera sistemi|Camera system|Система камер|Kamera sistemi
Ara toplam|Subtotal|Промежуточный итог|Ara cəm
Genel toplam|Grand total|Итого|Yekun cəm
fiyat girilmedi|price not entered|цена не указана|qiymət daxil edilməyib
girilmedi|not entered|не указано|daxil edilməyib
Binanın dış çevresini de izle|Also watch around the building|Наблюдать и вокруг здания|Binanın ətrafını da izlə
Biçim|Shape|Форма|Forma
Kol genişliği (m)|Flight width (m)|Ширина марша (м)|Qol eni (m)
Merdiven|Stairs|Лестница|Pilləkən
Dönüşlü merdiven|U-shaped stairs|П-образная лестница|Dönüşlü pilləkən
Düz merdiven|Straight stairs|Прямая лестница|Düz pilləkən
Katlar ve merdiven|Floors and stairs|Этажи и лестницы|Mərtəbələr və pilləkən
＋ Üst kat ekle|＋ Add upper floor|＋ Добавить верхний этаж|＋ Üst mərtəbə əlavə et
Üst kat ekle|Add upper floor|Добавить верхний этаж|Üst mərtəbə əlavə et
Üst kat eklensin mi?|Add an upper floor?|Добавить верхний этаж?|Üst mərtəbə əlavə edilsin?
Merdivenin çıkacağı bir üst kat yok. Bu katın planı kopyalanarak yeni kat eklenebilir.|There is no upper floor for the stairs. A new floor can be added by copying this plan.|Нет верхнего этажа для лестницы. Можно добавить этаж, скопировав этот план.|Pilləkənin çıxacağı üst mərtəbə yoxdur. Bu plan köçürülərək yeni mərtəbə əlavə edilə bilər.
Özel bölge|Private zone|Приватная зона|Özəl zona
🔒 Özel bölge işaretle|🔒 Mark private zone|🔒 Отметить приватную зону|🔒 Özəl zonanı işarələ
Kameraların izlememesi gereken yeri (yatak odası köşesi, komşu bahçesi, soyunma alanı) işaretleyin.|Mark places cameras must not watch (bedroom corner, neighbour's garden, changing area).|Отметьте места, которые камеры не должны снимать (угол спальни, сад соседей, раздевалка).|Kameraların izləməməli olduğu yeri işarələyin (yataq otağı, qonşunun bağı, soyunma yeri).
Dış görünüm (cephe, çatı)|Exterior (facade, roof)|Внешний вид (фасад, крыша)|Xarici görünüş (fasad, dam)
Cephe rengi|Facade colour|Цвет фасада|Fasad rəngi
Çatı rengi|Roof colour|Цвет крыши|Dam rəngi
Çatı biçimi|Roof shape|Форма крыши|Dam forması
Yapı türü|Building type|Тип здания|Bina növü
Kırma (4 yana)|Hip roof|Вальмовая|Dördyamaclı
Beşik (2 yana)|Gable roof|Двускатная|İkiyamaclı
Düz teras|Flat roof|Плоская|Düz dam
Ev|House|Дом|Ev
Depo / sanayi|Warehouse / industrial|Склад / производство|Anbar / sənaye
🏡 Dış görünüm|🏡 Exterior|🏡 Снаружи|🏡 Xarici görünüş
Yatak odası|Bedroom|Спальня|Yataq otağı
Çocuk odası|Children's room|Детская|Uşaq otağı
Çalışma odası|Study|Кабинет|İş otağı
Salon|Living room|Гостиная|Qonaq otağı
Mutfak|Kitchen|Кухня|Mətbəx
Koridor|Corridor|Коридор|Dəhliz
Antre|Hallway|Прихожая|Giriş
Banyo|Bathroom|Ванная|Hamam
Çalışma|Study|Кабинет|İş otağı
İşyeri|Business|Предприятие|İş yeri
Dış mekân|Outdoor|Улица|Açıq hava
Dış kapı|Entrance door|Входная дверь|Giriş qapısı
Dış aydınlatma|Outdoor lighting|Наружный свет|Xarici işıq
Odaları döşeyin.|Furnish the rooms.|Обставьте комнаты.|Otaqları mebelləyin.
✨ Odaları otomatik döşe|✨ Furnish rooms automatically|✨ Обставить автоматически|✨ Otaqları avtomatik mebellə
ya da kendiniz seçin:|or choose yourself:|или выберите сами:|və ya özünüz seçin:
Buzdolabı, gardırop ve kitaplık gibi yüksek eşyalar kameranın görüşünü keser; kapsama hesabına girer.|Tall items such as fridges, wardrobes and bookcases block the camera view and are included in the coverage calculation.|Высокие предметы (холодильник, шкаф) закрывают обзор и учитываются в расчёте.|Soyuducu, dolab kimi hündür əşyalar görüşü kəsir və hesabda nəzərə alınır.
Bu kattaki bütün eşyaları kaldır|Remove all furniture on this floor|Убрать всю мебель на этаже|Bu mərtəbədəki bütün əşyaları sil
Sonraki adım: Eşya →|Next step: Furniture →|Далее: мебель →|Növbəti addım: Əşya →
Sonraki adım: Akıllı ev →|Next step: Smart home →|Далее: умный дом →|Növbəti addım: Ağıllı ev →
🏠 Planım yok: hazır ev planından başla|🏠 No plan: start from a ready-made plan|🏠 Нет плана: начать с готового|🏠 Planım yoxdur: hazır plandan başla
Hazır plan|Ready-made plan|Готовый план|Hazır plan
Hazır plan seç|Choose a ready-made plan|Выберите готовый план|Hazır plan seçin
Kanepe (3 kişilik)|Sofa (3 seats)|Диван (3 места)|Divan (3 nəfərlik)
Kanepe (2 kişilik)|Sofa (2 seats)|Диван (2 места)|Divan (2 nəfərlik)
Berjer|Armchair|Кресло|Kreslo
Orta sehpa|Coffee table|Журнальный столик|Jurnal masası
TV ünitesi + televizyon|TV unit + television|Тумба + телевизор|TV altlığı + televizor
Yemek masası + sandalyeler|Dining table + chairs|Обеденный стол + стулья|Yemək masası + stullar
Sandalye|Chair|Стул|Stul
Kitaplık|Bookcase|Книжный шкаф|Kitab rəfi
Halı|Rug|Ковёр|Xalça
Saksı bitkisi|Potted plant|Растение в горшке|Dibçək bitkisi
Lambader|Floor lamp|Торшер|Döşəmə lampası
Mutfak dolabı ve tezgâh|Kitchen cabinets and worktop|Кухонный гарнитур|Mətbəx dolabı və dəzgah
Buzdolabı|Fridge|Холодильник|Soyuducu
Mutfak masası (4 kişilik)|Kitchen table (4 seats)|Кухонный стол (4 места)|Mətbəx masası (4 nəfərlik)
Çift kişilik yatak|Double bed|Двуспальная кровать|İkinəfərlik çarpayı
Tek kişilik yatak|Single bed|Односпальная кровать|Birnəfərlik çarpayı
Komodin|Bedside table|Тумбочка|Tumba
Gardırop|Wardrobe|Гардероб|Qarderob
Çalışma masası + koltuk|Desk + chair|Рабочий стол + кресло|İş masası + kreslo
Banyo dolabı + lavabo + ayna|Vanity + basin + mirror|Тумба с раковиной и зеркалом|Hamam dolabı + əlüzyuyan + güzgü
Klozet|Toilet|Унитаз|Unitaz
Duşakabin|Shower cabin|Душевая кабина|Duş kabini
Küvet|Bathtub|Ванна|Vanna
Çamaşır makinesi|Washing machine|Стиральная машина|Paltaryuyan
Portmanto / vestiyer|Coat rack|Вешалка|Asılqan
Çelik depo rafı|Steel storage rack|Стальной стеллаж|Polad anbar rəfi
Palet + koliler|Pallet + boxes|Паллета + коробки|Palet + qutular
Satış / kasa tezgâhı|Sales counter|Прилавок|Satış piştaxtası
Vitrin / dolap|Display cabinet|Витрина|Vitrin
Otomobil|Car|Автомобиль|Avtomobil
Ağaç|Tree|Дерево|Ağac
Bahçe masası + sandalyeler|Garden table + chairs|Садовый стол + стулья|Bağ masası + stullar
Akıllı ev ve dış güvenlik (Zigbee).|Smart home and outdoor security (Zigbee).|Умный дом и наружная охрана (Zigbee).|Ağıllı ev və xarici təhlükəsizlik (Zigbee).
Tek tuşla tasarlayın; ışık, kilit, sensör ve kameraların birlikte çalışmasını canlı izletin.|Design it with one click and show live how lights, lock, sensors and cameras work together.|Спроектируйте одним нажатием и покажите вживую, как свет, замок, датчики и камеры работают вместе.|Bir düymə ilə layihələndirin; işıq, kilid, sensor və kameraların birgə işini canlı göstərin.
✨ Akıllı evi benim için tasarla|✨ Design the smart home for me|✨ Спроектировать умный дом|✨ Ağıllı evi mənim üçün layihələndir
Canlı senaryolar|Live scenarios|Живые сценарии|Canlı ssenarilər
Bir senaryoya basın: kişi evde yürür, sensörler onu gördükçe sistem canlı çalışır.|Press a scenario: a person walks through the house and the system reacts live as sensors see them.|Нажмите сценарий: человек идёт по дому, и система реагирует, когда датчики его видят.|Ssenariyə basın: insan evdə gəzir, sensorlar gördükcə sistem canlı işləyir.
Cihaz ekle|Add device|Добавить устройство|Cihaz əlavə et
Eve geliş (akşam)|Arriving home (evening)|Возвращение домой (вечер)|Evə gəliş (axşam)
Gece modu|Night mode|Ночной режим|Gecə rejimi
Evden çıkış|Leaving home|Уход из дома|Evdən çıxış
Hırsız alarmı|Burglar alarm|Охранная тревога|Oğru siqnalı
Duman algılandı|Smoke detected|Обнаружен дым|Tüstü aşkarlandı
Su kaçağı|Water leak|Протечка воды|Su sızması
Merkez|Hub|Центр|Mərkəz
Aydınlatma|Lighting|Освещение|İşıqlandırma
Güvenlik|Security|Охрана|Təhlükəsizlik
Emniyet|Safety|Безопасность|Mühafizə
Konfor|Comfort|Комфорт|Komfort
Zigbee ağı|Zigbee network|Сеть Zigbee|Zigbee şəbəkəsi
Bütün cihazlar ağa ulaşıyor|All devices reach the network|Все устройства в сети|Bütün cihazlar şəbəkəyə çatır
Ağ bağlantılarını 3B göster|Show network links in 3D|Показать связи в 3D|Şəbəkə əlaqələrini 3D göstər
Seç|Select|Выбрать|Seç
Ürün|Product|Товар|Məhsul
Adet|Qty|Кол-во|Say
Birim fiyat (₺)|Unit price (₺)|Цена за шт. (₺)|Vahid qiyməti (₺)
Dosyadan al (CSV)|Import file (CSV)|Из файла (CSV)|Fayldan al (CSV)
Excel'den yapıştır|Paste from Excel|Вставить из Excel|Excel-dən yapışdır
Fiyatlar bir kez girilir, bu bilgisayarda saklanır ve bütün projelerde kullanılır. KDV hariç girin.|Prices are entered once, stored on this computer and used in all projects. Enter them without VAT.|Цены вводятся один раз, хранятся на этом компьютере и используются во всех проектах. Без НДС.|Qiymətlər bir dəfə daxil edilir, bu kompüterdə saxlanılır və bütün layihələrdə istifadə olunur. ƏDV-siz yazın.
Kurulum ve ayar (cihaz başına)|Installation and setup (per device)|Монтаж и настройка (за устройство)|Quraşdırma və tənzimləmə (cihaz başına)
Akıllı ev kurulum ve ayarı|Smart home installation and setup|Монтаж и настройка умного дома|Ağıllı ev quraşdırılması
Bu kattaki bütün cihazları kaldır|Remove all devices on this floor|Убрать все устройства на этаже|Bu mərtəbədəki bütün cihazları sil
Müşteri ve teklif bilgileri|Customer and quote details|Клиент и предложение|Müştəri və təklif məlumatları
Firmanız|Your company|Ваша компания|Şirkətiniz
Müşteri adı|Customer name|Имя клиента|Müştəri adı
Müşteri|Customer|Клиент|Müştəri
Hazırlayan|Prepared by|Подготовил|Hazırlayan
Telefon|Phone|Телефон|Telefon
Adres|Address|Адрес|Ünvan
İndirim (%)|Discount (%)|Скидка (%)|Endirim (%)
KDV (%)|VAT (%)|НДС (%)|ƏDV (%)
Ne kadar kapsasın?|How much should be covered?|Какое покрытие нужно?|Nə qədər əhatə etsin?
Ekonomik: az kamera, ana alanlar (%80)|Economy: few cameras, main areas (80%)|Эконом: меньше камер (80%)|Ekonom: az kamera, əsas sahələr (80%)
Dengeli (%90)|Balanced (90%)|Сбалансированно (90%)|Balanslı (90%)
En az kör nokta: daha çok kamera (%95)|Fewest blind spots: more cameras (95%)|Минимум слепых зон: больше камер (95%)|Ən az kor nöqtə: daha çox kamera (95%)
Akıllı ev sistemi (Zigbee)|Smart home system (Zigbee)|Система умного дома (Zigbee)|Ağıllı ev sistemi (Zigbee)
Sistemler birlikte nasıl çalışır|How the systems work together|Как системы работают вместе|Sistemlər birgə necə işləyir
Cihazlar|Devices|Устройства|Cihazlar
Odalara göre dağılım|Devices by room|По комнатам|Otaqlar üzrə bölgü
Elektrik ve besleme|Power|Питание|Elektrik və qidalanma
Aydınlatma modülü (buat içi)|Light switch module (in-wall)|Модуль освещения (в подрозетник)|İşıq modulu (qutu içi)
Aydınlatma modülü (nötrsüz)|Light switch module (no neutral)|Модуль освещения (без нуля)|İşıq modulu (neytralsız)
Zigbee ağ geçidi|Zigbee gateway|Шлюз Zigbee|Zigbee şlüzü
Akıllı ev merkezi + Zigbee USB|Smart home hub + Zigbee USB|Центр умного дома + Zigbee USB|Ağıllı ev mərkəzi + Zigbee USB
Akıllı priz (enerji ölçer)|Smart plug (energy meter)|Умная розетка (счётчик)|Ağıllı rozetka (enerji ölçən)
Hareket sensörü (iç)|Motion sensor (indoor)|Датчик движения (внутр.)|Hərəkət sensoru (daxili)
Hareket sensörü (dış)|Motion sensor (outdoor)|Датчик движения (наружн.)|Hərəkət sensoru (xarici)
Kapı / pencere sensörü|Door / window sensor|Датчик двери / окна|Qapı / pəncərə sensoru
İç siren|Indoor siren|Внутренняя сирена|Daxili sirena
Akıllı kapı kilidi|Smart door lock|Умный замок|Ağıllı qapı kilidi
Duman dedektörü|Smoke detector|Датчик дыма|Tüstü detektoru
Su kaçağı sensörü|Water leak sensor|Датчик протечки|Su sızması sensoru
Sıcaklık ve nem sensörü|Temperature and humidity sensor|Датчик температуры и влажности|Temperatur və rütubət sensoru
Radyatör termostatı|Radiator thermostat|Термостат радиатора|Radiator termostatı
Klima / TV kumandası (kızılötesi)|AC / TV remote (infrared)|ИК-пульт для кондиционера / ТВ|Kondisioner / TV pultu (infraqırmızı)
Perde motoru|Curtain motor|Привод штор|Pərdə mühərriki
Panjur / kepenk modülü|Roller shutter module|Модуль рольставней|Jalüz modulu
Bahçe sulama vanası|Garden irrigation valve|Клапан полива|Bağ suvarma klapanı
`;
export const EXTRA = {}; for (const l of R.trim().split('\n')) { const [k, ...v] = l.split('|'); if (v.length === 3) EXTRA[k] = v; else throw new Error(`çeviri satırı: ${l}`); }
const br = Object.values(DEVICES).map((d) => d.brand.replace(/[/]/g, '\\/')).filter((v, i, a) => a.indexOf(v) === i).join('|');
export const EXTRA_PATTERNS = [
  [new RegExp(`^(.+) — ((?:${br}) .+)$`), ['%t1 — $2', '%t1 — $2', '%t1 — $2']],
  [/^(📡|💡|🔌|👁|🚪|📢|🔒|🔥|💧|🌡|♨️|❄️|🪟|🌱) ([^²]+?)( ⚠)?$/u, ['$1 %t2$3', '$1 %t2$3', '$1 %t2$3']],
  [/^(\d+) cihaz · (\d+) yönlendirici · en çok (\d+) atlama$/, ['$1 devices · $2 routers · up to $3 hops', '$1 устройств · $2 маршрутизаторов · до $3 переходов', '$1 cihaz · $2 yönləndirici · ən çox $3 keçid']],
  [/^([✓!✕i]) (.+)$/, ['$1 %t2', '$1 %t2', '$1 %t2']], [/^Akıllı ev: (.+)$/, ['Smart home: %t1', 'Умный дом: %t1', 'Ağıllı ev: %t1']],
  [/^Yerleştirilen cihazlar \((\d+)\)$/, ['Placed devices ($1)', 'Установленные устройства ($1)', 'Yerləşdirilən cihazlar ($1)']],
  [/^Şirket fiyat listesi(?: \((\d+) ürünün fiyatı eksik\)| ✓)?$/, ['Company price list (missing: $1)', 'Прайс-лист компании (нет цены: $1)', 'Şirkət qiymət siyahısı (çatışmır: $1)']],
  [/^(⚠ )?(\d+) kalemin fiyatı girilmedi; toplam bu kalemleri içermez\.$/, ['$1$2 items have no price; the total excludes them.', '$1Без цены позиций: $2; в итог они не входят.', '$1$2 mövqenin qiyməti yoxdur; cəmə daxil deyil.']],
  [/^İndirim \(%([\d.,]+)\)$/, ['Discount ($1%)', 'Скидка ($1%)', 'Endirim ($1%)']], [/^KDV \(%([\d.,]+)\)$/, ['VAT ($1%)', 'НДС ($1%)', 'ƏDV ($1%)']],
  [/^(\d+) \/ (\d+) ışık açık$/, ['$1 / $2 lights on', 'Включено $1 / $2', '$1 / $2 işıq yanır']], [/^(\d+) kamera$/, ['$1 cameras', 'Камер: $1', '$1 kamera']],
  [/^✕ (\d+) odaya hiçbir kameraya görünmeden girilebiliyor\.$/, ['✕ $1 rooms can be reached completely unseen.', '✕ В $1 комн. можно попасть незамеченным.', '✕ $1 otağa heç bir kameraya görünmədən girmək olur.']],
  [/^! (\d+) odaya yalnız çok kısa süre görünerek girilebiliyor\.$/, ['! $1 rooms can be reached with only a brief glimpse.', '! В $1 комн. можно попасть, мелькнув лишь на мгновение.', '! $1 otağa çox qısa müddət görünərək girmək olur.']],
  [/^Kabul: kişi kameraların yerini biliyor, dış kapıdan giriyor ve ([\d.,]+) m\/sn yürüyor; (\d+) sn'den kısa görülme yeterli sayılmaz\. Pencereden giriş hesaba katılmaz\.$/, ['Assumes the person knows the cameras, enters by the front door and walks $1 m/s; under $2 s in view does not count. Entry by window is not included.', 'Допущение: человек знает расположение камер, входит через дверь и идёт $1 м/с; менее $2 с в кадре не считается. Вход через окно не учитывается.', 'Qəbul: şəxs kameraların yerini bilir, qapıdan girir və $1 m/san yeriyir; $2 san-dən qısa görünmə sayılmır. Pəncərədən giriş nəzərə alınmır.']],
  [/^En kritik kamera: (.+)\. Bozulursa kapsama %([\d.,]+) yerine %([\d.,]+) olur\.$/, ['Most critical camera: $1. If it fails, coverage drops from $2% to $3%.', 'Самая важная камера: $1. При отказе покрытие упадёт с $2% до $3%.', 'Ən vacib kamera: $1. Xarab olsa əhatə %$2-dən %$3-ə düşür.']],
  [/^Bütün kapılar açık kalırsa kapsama %([\d.,]+) yerine %([\d.,]+) olur\.$/, ['If every door stays open, coverage drops from $1% to $2%.', 'Если все двери открыты, покрытие изменится с $1% до $2%.', 'Bütün qapılar açıq qalsa əhatə %$1 əvəzinə %$2 olur.']],
  [/^✕ (.+): açık kapı kanadı yüzü gizliyor\.$/, ['✕ %t1: the open door leaf hides the face.', '✕ %t1: открытая дверь закрывает лицо.', '✕ %t1: açıq qapı üzü gizlədir.']],
  [/^(\d+) kapı kanadı 70° açık ve 2,05 m yüksek kabul edildi\. Kameranın önüne kanat geliyorsa kamerayı kapının öbür yanına alın\.$/, ['$1 door leaves assumed open 70° and 2.05 m high. If a leaf blocks a camera, move it to the other side of the door.', 'Принято: $1 створок открыты на 70°, высота 2,05 м. Если створка закрывает камеру, перенесите её на другую сторону двери.', '$1 qapı 70° açıq və 2,05 m hündür qəbul edildi. Qapı kameranın qabağını tutursa, kameranı o biri tərəfə keçirin.']],
  [/^En yakın duvara ([\d.,]+) m; o duvarın uçlarına ([\d.,]+) m ve ([\d.,]+) m$/, ['$1 m from nearest wall; $2 m and $3 m from its ends', '$1 м от стены; $2 м и $3 м от её концов', 'Ən yaxın divara $1 m; uclarına $2 m və $3 m']],
];
