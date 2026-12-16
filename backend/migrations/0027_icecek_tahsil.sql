ALTER TABLE icecek_satislari ADD COLUMN tahsil_tutar_kurus bigint CHECK (tahsil_tutar_kurus BETWEEN 0 AND tutar_kurus);
