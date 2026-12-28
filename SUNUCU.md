# Uzaktan bağlantı sunucusu

Telefon ve bilgisayar aynı Wi-Fi'deyse bu belgeye gerek yoktur. Telefon sahada, bilgisayar ofisteyse ikisini buluşturan küçük bir sunucu gerekir. Sunucu ölçüleri ve fotoğrafları okuyamaz; yalnız şifreli hâllerini saklar ve iletir.

## Gerekenler

- Sürekli açık bir Linux sunucu (en küçük paket yeter: 1 işlemci, 1 GB bellek) ve Docker
- Bir alan adı ya da alt alan adı, örneğin `olcu.sirketim.com`, sunucunun IP adresine yönlendirilmiş
- 80 ve 443 numaralı kapıların açık olması

Hesabı şirketin açması daha doğrudur, çünkü müşteri evlerinin planları (şifreli olsa da) burada durur.

## Kurulum

```
git clone https://github.com/Ruslan7y/olcme_cihazBaglantisi
cd olcme_cihazBaglantisi
echo "ALAN_ADI=olcu.sirketim.com" > .env
echo "ERISIM_SIFRESI=uzun-bir-sifre" >> .env
docker compose up -d
```

HTTPS sertifikasını Caddy kendiliğinden alır. `https://olcu.sirketim.com/health` adresi `ok` yazıyorsa sunucu hazırdır.

## Programda

**📱 Telefon bağla** → **İnternet üzerinden** → adres `wss://olcu.sirketim.com`, sunucu şifresi `ERISIM_SIFRESI` değeri. Şifre yalnız yeni proje açarken sorulur; telefonlar QR kodla bağlanır, şifreyi bilmeleri gerekmez.

## Bakım

- Veriler `veri` biriminde, tek dosyada durur: `docker compose cp olcu:/veri ./yedek`
- Güncelleme: `git pull && docker compose up -d --build`
- Bir projede en çok 40 kişi ve 1 GB veri olabilir (`core/relay.py` başındaki sabitler).
