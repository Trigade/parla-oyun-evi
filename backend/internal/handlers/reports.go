package handlers

import (
	"net/http"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

type gelir struct {
	Sayisi           int64 `json:"sayisi"`
	ToplamCiroKurus  int64 `json:"toplam_ciro_kurus"`
	NakitKurus       int64 `json:"nakit_kurus"`
	NakitSayisi      int64 `json:"nakit_sayisi"`
	KrediKartiKurus  int64 `json:"kredi_karti_kurus"`
	KrediKartiSayisi int64 `json:"kredi_karti_sayisi"`
}
type dailyBreakdown struct {
	Kaynaklar    map[string]int64 `json:"kaynaklar"`
	Tarih        string           `json:"tarih"`
	CiroKurus    int64            `json:"ciro_kurus"`
	OturumSayisi int64            `json:"oturum_sayisi"`
}

type reportResponse struct {
	Kaynaklar        map[string]*gelir `json:"kaynaklar"`
	IcecekKurus      int64             `json:"icecek_kurus"`
	OturumKurus      int64             `json:"oturum_kurus"`
	IcecekSayisi     int64             `json:"icecek_sayisi"`
	ToplamCiroKurus  int64             `json:"toplam_ciro_kurus"`
	OturumSayisi     int64             `json:"oturum_sayisi"`
	NakitKurus       int64             `json:"nakit_kurus"`
	NakitSayisi      int64             `json:"nakit_sayisi"`
	KrediKartiKurus  int64             `json:"kredi_karti_kurus"`
	KrediKartiSayisi int64             `json:"kredi_karti_sayisi"`
	PaketSatisKurus  int64             `json:"paket_satis_kurus"`
	PaketSatisSayisi int64             `json:"paket_satis_sayisi"`
	GunlukKirilim    []dailyBreakdown  `json:"gunluk_kirilim"`
}

// GetReport verilen tarih aralığında toplam ciroyu, oturum sayısını ve ödeme
// tipi dağılımını döner. Ciro iki kalemden oluşur: kapanmış oturumlar (çıkış
// zamanına göre) ve satılan paketler (satın alma zamanına göre). Oturum
// sayısı yalnızca oturumları sayar; paket satışları ayrıca raporlanır.
// Sadece yönetici erişebilir (bkz. router).
func (a *API) GetReport(w http.ResponseWriter, r *http.Request) {
	fromStr := r.URL.Query().Get("from")
	toStr := r.URL.Query().Get("to")
	if fromStr == "" || toStr == "" {
		writeError(w, http.StatusBadRequest, "Başlangıç ve bitiş tarihi zorunludur.")
		return
	}

	from, err := time.ParseInLocation("2006-01-02", fromStr, BusinessLocation)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Geçersiz başlangıç tarihi.")
		return
	}
	to, err := time.ParseInLocation("2006-01-02", toStr, BusinessLocation)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Geçersiz bitiş tarihi.")
		return
	}
	// to tarihini (Türkiye saatiyle) gün sonuna kadar kapsayacak şekilde genişlet
	toExclusive := to.Add(24 * time.Hour)

	ctx := r.Context()
	tx, err := a.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		writeServerError(w, http.StatusInternalServerError, "rapor işlemi başlatılamadı", err)
		return
	}
	defer tx.Rollback(ctx)
	var resp reportResponse

	resp.Kaynaklar = map[string]*gelir{"oturum": {}, "paket": {}, "icecek": {}}
	gunler := map[string]*dailyBreakdown{}
	rows, err := tx.Query(ctx, `
 WITH gelirler(kaynak,zaman,tip,tutar) AS (
 SELECT 'oturum',coalesce(on_odeme_zamani,cikis_zamani),odeme_tipi::text,tahsil_tutar_kurus
 FROM sessions WHERE durum='kapali' OR on_odeme_yapildi_mi
 UNION ALL SELECT 'paket',satin_alma_zamani,odeme_tipi,tutar_kurus FROM customer_packages WHERE odeme_tipi IS NOT NULL
 UNION ALL SELECT 'icecek',tahsil_zamani,odeme_tipi,COALESCE(tahsil_tutar_kurus,tutar_kurus) FROM icecek_satislari WHERE NOT iptal_edildi AND odeme_tipi IS NOT NULL
 )
 SELECT kaynak,to_char(zaman AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD'),coalesce(tip,''),coalesce(sum(tutar),0),count(*)
 FROM gelirler WHERE zaman >= $1 AND zaman < $2 GROUP BY 1,2,3`, from, toExclusive)
	if err != nil {
		writeServerError(w, 500, "Rapor hesaplanamadı", err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var kaynak, tarih, tip string
		var tutar, n int64
		if err := rows.Scan(&kaynak, &tarih, &tip, &tutar, &n); err != nil {
			writeServerError(w, 500, "Rapor okunamadı", err)
			return
		}
		g := resp.Kaynaklar[kaynak]
		g.ToplamCiroKurus += tutar
		g.Sayisi += n
		resp.ToplamCiroKurus += tutar
		switch tip {
		case "nakit":
			g.NakitKurus += tutar
			g.NakitSayisi += n
			resp.NakitKurus += tutar
			resp.NakitSayisi += n
		case "kredi_karti":
			g.KrediKartiKurus += tutar
			g.KrediKartiSayisi += n
			resp.KrediKartiKurus += tutar
			resp.KrediKartiSayisi += n
		}
		d := gunler[tarih]
		if d == nil {
			d = &dailyBreakdown{Tarih: tarih, Kaynaklar: map[string]int64{"oturum": 0, "paket": 0, "icecek": 0}}
			gunler[tarih] = d
		}
		d.CiroKurus += tutar
		d.Kaynaklar[kaynak] += tutar
		if kaynak == "oturum" {
			d.OturumSayisi += n
		}
	}
	if err := rows.Err(); err != nil {
		writeServerError(w, 500, "Günlük kırılım okunamadı", err)
		return
	}
	resp.OturumKurus, resp.OturumSayisi = resp.Kaynaklar["oturum"].ToplamCiroKurus, resp.Kaynaklar["oturum"].Sayisi
	resp.PaketSatisKurus, resp.PaketSatisSayisi = resp.Kaynaklar["paket"].ToplamCiroKurus, resp.Kaynaklar["paket"].Sayisi
	resp.IcecekKurus, resp.IcecekSayisi = resp.Kaynaklar["icecek"].ToplamCiroKurus, resp.Kaynaklar["icecek"].Sayisi
	resp.GunlukKirilim = make([]dailyBreakdown, 0, len(gunler))
	for _, d := range gunler {
		resp.GunlukKirilim = append(resp.GunlukKirilim, *d)
	}
	sort.Slice(resp.GunlukKirilim, func(i, j int) bool {
		return resp.GunlukKirilim[i].Tarih < resp.GunlukKirilim[j].Tarih
	})

	if err := tx.Commit(ctx); err != nil {
		writeServerError(w, http.StatusInternalServerError, "rapor işlemi tamamlanamadı", err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
