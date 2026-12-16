CREATE TABLE menu_urunleri (
 id bigserial PRIMARY KEY, ad text NOT NULL CHECK (btrim(ad) <> ''),
 fiyat_kurus bigint NOT NULL CHECK (fiyat_kurus >= 0),
 aktif boolean NOT NULL DEFAULT true, sira int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO menu_urunleri(ad,fiyat_kurus,sira)
SELECT * FROM (VALUES ('Kahve',6000,1),('Su',2000,2),('Soda',3000,3),
 ('Meyve Suyu (Paket)',3500,4),('Meyve Suyu (Büyük)',7000,5),('Meyve Suyu (Küçük)',4000,6)) m
WHERE NOT EXISTS (SELECT FROM menu_urunleri);

CREATE TABLE icecek_satislari (
 id bigserial PRIMARY KEY, urun_id bigint NOT NULL REFERENCES menu_urunleri,
 urun_adi text NOT NULL, birim_fiyat_kurus bigint NOT NULL CHECK (birim_fiyat_kurus >= 0),
 adet int NOT NULL CHECK (adet > 0), tutar_kurus bigint NOT NULL CHECK (tutar_kurus = adet * birim_fiyat_kurus),
 odeme_tipi text NOT NULL CHECK (odeme_tipi IN ('nakit','kredi_karti')),
 customer_id bigint REFERENCES customers ON DELETE SET NULL, session_id bigint REFERENCES sessions ON DELETE SET NULL,
 business_day_id bigint NOT NULL REFERENCES business_days, satis_zamani timestamptz NOT NULL DEFAULT now(),
 created_by bigint NOT NULL REFERENCES users, iptal_edildi boolean NOT NULL DEFAULT false,
 iptal_zamani timestamptz, iptal_eden bigint REFERENCES users
);
CREATE INDEX icecek_gun ON icecek_satislari(business_day_id,id);
CREATE INDEX icecek_tarih ON icecek_satislari(satis_zamani) WHERE NOT iptal_edildi;
