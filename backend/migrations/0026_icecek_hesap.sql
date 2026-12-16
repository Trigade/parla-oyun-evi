ALTER TABLE icecek_satislari ALTER COLUMN odeme_tipi DROP NOT NULL,
 ADD COLUMN tahsil_zamani timestamptz;
UPDATE icecek_satislari SET tahsil_zamani = satis_zamani;
ALTER TABLE icecek_satislari ADD CHECK ((odeme_tipi IS NULL) = (tahsil_zamani IS NULL));
CREATE INDEX icecek_oturum ON icecek_satislari(session_id) WHERE NOT iptal_edildi;
CREATE INDEX icecek_tahsil ON icecek_satislari(tahsil_zamani) WHERE NOT iptal_edildi;
