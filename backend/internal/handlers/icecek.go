package handlers

import (
	"encoding/json"
	"math"
	"math/bits"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"parla-oyun-evi/backend/internal/auth"
)

type menuUrunu struct {
	ID         int64  `json:"id"`
	Ad         string `json:"ad"`
	FiyatKurus int64  `json:"fiyat_kurus"`
	Aktif      bool   `json:"aktif"`
	Sira       int32  `json:"sira"`
}

type icecekSatisi struct {
	ID              int64      `json:"id"`
	UrunID          int64      `json:"urun_id"`
	UrunAdi         string     `json:"urun_adi"`
	BirimFiyatKurus int64      `json:"birim_fiyat_kurus"`
	Adet            int32      `json:"adet"`
	TutarKurus      int64      `json:"tutar_kurus"`
	OdemeTipi       *string    `json:"odeme_tipi"`
	CustomerID      *int64     `json:"customer_id"`
	SessionID       *int64     `json:"session_id"`
	BusinessDayID   int64      `json:"business_day_id"`
	SatisZamani     time.Time  `json:"satis_zamani"`
	CreatedBy       int64      `json:"created_by"`
	IptalEdildi     bool       `json:"iptal_edildi"`
	IptalZamani     *time.Time `json:"iptal_zamani"`
	IptalEden       *int64     `json:"iptal_eden"`
}

// ListMenu menü ürünlerini listeler.
func (a *API) ListMenu(w http.ResponseWriter, r *http.Request) {
	c, _ := auth.FromContext(r.Context())
	all := r.URL.Query().Get("tumu") == "1"
	if all && !c.IsAdmin {
		writeError(w, http.StatusForbidden, "Yönetici yetkisi gerekli.")
		return
	}
	q := "SELECT id,ad,fiyat_kurus,aktif,sira FROM menu_urunleri"
	if !all {
		q += " WHERE aktif"
	}
	q += " ORDER BY sira,id"
	rows, e := a.DB.Query(r.Context(), q)
	if e != nil {
		writeServerError(w, http.StatusInternalServerError, "Liste alınamadı", e)
		return
	}
	data, e := pgx.CollectRows(rows, pgx.RowToStructByPos[menuUrunu])
	if e != nil {
		writeServerError(w, http.StatusInternalServerError, "Liste okunamadı", e)
		return
	}
	writeJSON(w, http.StatusOK, data)
}

// ListIcecekSatislari açık iş gününün içecek satışlarını listeler.
func (a *API) ListIcecekSatislari(w http.ResponseWriter, r *http.Request) {
	q := "SELECT i.id,i.urun_id,i.urun_adi,i.birim_fiyat_kurus,i.adet,i.tutar_kurus,i.odeme_tipi,i.customer_id,i.session_id,i.business_day_id,i.satis_zamani,i.created_by,i.iptal_edildi,i.iptal_zamani,i.iptal_eden FROM icecek_satislari i JOIN business_days b ON b.id=i.business_day_id WHERE "
	var args []any
	if raw := chi.URLParam(r, "id"); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			writeError(w, http.StatusBadRequest, "Geçersiz oturum")
			return
		}
		q += "i.session_id=$1 AND NOT i.iptal_edildi"
		args = append(args, id)
	} else {
		q += "b.durum='acik'"
	}
	rows, e := a.DB.Query(r.Context(), q+" ORDER BY i.id DESC", args...)
	if e != nil {
		writeServerError(w, http.StatusInternalServerError, "Liste alınamadı", e)
		return
	}
	data, e := pgx.CollectRows(rows, pgx.RowToStructByPos[icecekSatisi])
	if e != nil {
		writeServerError(w, http.StatusInternalServerError, "Liste okunamadı", e)
		return
	}
	writeJSON(w, http.StatusOK, data)
}

type menuUrunIstegi struct {
	Ad    *string
	Fiyat *int64 `json:"fiyat_kurus"`
	Aktif *bool
	Sira  *int32
}

func menuUrununuOku(r *http.Request) (menuUrunIstegi, bool) {
	var u menuUrunIstegi
	if json.NewDecoder(r.Body).Decode(&u) != nil || u.Fiyat != nil && *u.Fiyat < 0 {
		return u, false
	}
	if u.Ad != nil {
		*u.Ad = strings.TrimSpace(*u.Ad)
		if *u.Ad == "" {
			return u, false
		}
	}
	return u, true
}

// CreateMenuItem yeni menü ürünü ekler.
func (a *API) CreateMenuItem(w http.ResponseWriter, r *http.Request) {
	u, ok := menuUrununuOku(r)
	if !ok || u.Ad == nil || u.Fiyat == nil {
		writeError(w, http.StatusBadRequest, "Ürün adı veya fiyatı geçersiz.")
		return
	}
	var id int64
	e := a.DB.QueryRow(r.Context(), "INSERT INTO menu_urunleri(ad,fiyat_kurus,aktif,sira) VALUES($1,$2,coalesce($3,true),coalesce($4,0)) RETURNING id", u.Ad, u.Fiyat, u.Aktif, u.Sira).Scan(&id)
	menuKayitSonucu(w, r, id, u, e, http.StatusCreated)
}

// UpdateMenuItem menü ürününü günceller.
func (a *API) UpdateMenuItem(w http.ResponseWriter, r *http.Request) {
	u, ok := menuUrununuOku(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "Ürün adı veya fiyatı geçersiz.")
		return
	}
	id, e := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if e != nil {
		writeError(w, http.StatusBadRequest, "Geçersiz ürün.")
		return
	}
	e = a.DB.QueryRow(r.Context(), "UPDATE menu_urunleri SET ad=coalesce($2,ad),fiyat_kurus=coalesce($3,fiyat_kurus),aktif=coalesce($4,aktif),sira=coalesce($5,sira) WHERE id=$1 RETURNING id", id, u.Ad, u.Fiyat, u.Aktif, u.Sira).Scan(&id)
	menuKayitSonucu(w, r, id, u, e, http.StatusOK)
}

func menuKayitSonucu(w http.ResponseWriter, r *http.Request, id int64, u menuUrunIstegi, e error, status int) {
	if e == pgx.ErrNoRows {
		writeError(w, http.StatusNotFound, "Ürün bulunamadı.")
		return
	}
	if e != nil {
		writeServerError(w, http.StatusInternalServerError, "Ürün kaydedilemedi", e)
		return
	}
	islemDetay(r, map[string]any{"urun_id": id, "urun": u})
	writeJSON(w, status, map[string]any{"id": id})
}

func kalemToplami(f int64, n int32) (int64, bool) {
	if n <= 0 || f < 0 || f > math.MaxInt64/int64(n) {
		return 0, false
	}
	return f * int64(n), true
}

// CreateIcecekSatisi sepetteki içeceklerin satışını kaydeder.
func (a *API) CreateIcecekSatisi(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	c, _ := auth.FromContext(ctx)
	fail := func(e error) {
		writeServerError(w, http.StatusInternalServerError, "İçecek işlemi tamamlanamadı", e)
	}
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		fail(e)
		return
	}
	defer tx.Rollback(ctx)
	if !acikGunuKilitle(w, ctx, tx) {
		return
	}
	var b struct {
		Kalemler []struct {
			ID   int64 `json:"urun_id"`
			Adet int32 `json:"adet"`
		} `json:"kalemler"`
	}
	if json.NewDecoder(r.Body).Decode(&b) != nil || len(b.Kalemler) == 0 {
		writeError(w, http.StatusBadRequest, "Kalemler geçersiz")
		return
	}
	sid, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Geçersiz oturum")
		return
	}
	var cid int64
	e = tx.QueryRow(ctx, "SELECT customer_id FROM sessions WHERE id=$1 AND durum='acik' FOR UPDATE", sid).Scan(&cid)
	if e == pgx.ErrNoRows {
		writeError(w, http.StatusConflict, "Açık oturum bulunamadı")
		return
	}
	if e != nil {
		fail(e)
		return
	}
	var total int64
	var ids []int64
	for _, k := range b.Kalemler {
		var ad string
		var fiyat, id int64
		e = tx.QueryRow(ctx, "SELECT ad,fiyat_kurus FROM menu_urunleri WHERE id=$1 AND aktif FOR SHARE", k.ID).Scan(&ad, &fiyat)
		if e == pgx.ErrNoRows {
			writeError(w, http.StatusBadRequest, "Ürün satışa kapalı veya bulunamadı.")
			return
		}
		if e != nil {
			fail(e)
			return
		}
		t, ok := kalemToplami(fiyat, k.Adet)
		if !ok || total > math.MaxInt64-t {
			writeError(w, http.StatusBadRequest, "Adet veya tutar geçersiz.")
			return
		}
		total += t
		e = tx.QueryRow(ctx, `INSERT INTO icecek_satislari(urun_id,urun_adi,birim_fiyat_kurus,adet,tutar_kurus,odeme_tipi,customer_id,session_id,created_by,business_day_id)
SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,id FROM business_days WHERE durum='acik' RETURNING id`, k.ID, ad, fiyat, k.Adet, t, nil, cid, sid, c.UserID).Scan(&id)
		if e != nil {
			fail(e)
			return
		}
		ids = append(ids, id)
	}
	if e = tx.Commit(ctx); e != nil {
		fail(e)
		return
	}
	res := map[string]any{"ids": ids, "tutar_kurus": total, "session_id": sid}
	islemDetay(r, res)
	writeJSON(w, http.StatusCreated, res)
}

// CancelIcecekSatisi açık iş günündeki içecek satışını iptal eder.
func (a *API) CancelIcecekSatisi(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	c, _ := auth.FromContext(ctx)
	fail := func(e error) {
		writeServerError(w, http.StatusInternalServerError, "İçecek işlemi tamamlanamadı", e)
	}
	tx, e := a.DB.Begin(ctx)
	if e != nil {
		fail(e)
		return
	}
	defer tx.Rollback(ctx)
	if !acikGunuKilitle(w, ctx, tx) {
		return
	}
	raw := chi.URLParam(r, "id")
	var sid *int64
	if sale := chi.URLParam(r, "satisId"); sale != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			writeError(w, http.StatusBadRequest, "Geçersiz oturum")
			return
		}
		sid = &n
		raw = sale
	} else if !c.IsAdmin {
		writeError(w, http.StatusForbidden, "Yönetici yetkisi gerekli")
		return
	}
	id, e := strconv.ParseInt(raw, 10, 64)
	if e != nil {
		writeError(w, http.StatusBadRequest, "Geçersiz satış.")
		return
	}
	tag, e := tx.Exec(ctx, "UPDATE icecek_satislari SET iptal_edildi=true,iptal_zamani=now(),iptal_eden=$2 WHERE id=$1 AND NOT iptal_edildi AND ($3::bigint IS NULL OR (session_id=$3 AND odeme_tipi IS NULL)) AND business_day_id=(SELECT id FROM business_days WHERE durum='acik')", id, c.UserID, sid)
	if e != nil {
		fail(e)
		return
	}
	if tag.RowsAffected() != 1 {
		writeError(w, http.StatusConflict, "Satış iptal edilemez.")
		return
	}
	if e = tx.Commit(ctx); e != nil {
		fail(e)
		return
	}
	islemDetay(r, map[string]any{"iptal_satis_id": id})
	writeJSON(w, http.StatusOK, map[string]any{"id": id})
}

func icecekTipi(ana, secim string, ayri bool) string {
	if ayri {
		return secim
	}
	return ana
}

func ozelToplamDagit(ozel int64, fiyatlar []int64) (int64, []int64) {
	var toplam int64
	for _, f := range fiyatlar {
		toplam += f
	}
	if ozel >= toplam {
		return ozel - toplam, fiyatlar
	}
	paylar := make([]int64, len(fiyatlar))
	kalan := ozel
	var biriken, verilen int64
	// Birikimli payı aşağı yuvarla. Son satır kalan kuruşları alır.
	for i, f := range fiyatlar {
		if i == len(fiyatlar)-1 {
			paylar[i] = kalan
			break
		}
		biriken += f
		hi, lo := bits.Mul64(uint64(biriken), uint64(ozel))
		pay, _ := bits.Div64(hi, lo, uint64(toplam))
		paylar[i] = int64(pay) - verilen
		verilen = int64(pay)
		kalan -= paylar[i]
	}
	return 0, paylar
}

func icecekTahsilEt(w http.ResponseWriter, r *http.Request, tx pgx.Tx, id int64, tip string) (int64, bool) {
	_, tahsil, _, ok := icecekHesabiniKapat(w, r, tx, id, tip, nil)
	return tahsil, ok
}

// Oturum kilidi yeni kalem eklenmesini, satır kilidi eşzamanlı iptali önler.
func icecekHesabiniKapat(w http.ResponseWriter, r *http.Request, tx pgx.Tx, id int64, tip string, ozel *int64) (normal, tahsil, oturum int64, ok bool) {
	ctx := r.Context()
	var ids, fiyatlar []int64
	err := tx.QueryRow(ctx, `SELECT array_agg(id ORDER BY id),array_agg(tutar_kurus ORDER BY id) FROM (
 SELECT id,tutar_kurus FROM icecek_satislari WHERE session_id=$1 AND NOT iptal_edildi AND odeme_tipi IS NULL FOR UPDATE
 ) kalemler`, id).Scan(&ids, &fiyatlar)
	if err != nil {
		writeServerError(w, 500, "İçecek hesabı okunamadı", err)
		return
	}
	for _, f := range fiyatlar {
		normal += f
	}
	tahsil = normal
	if ozel != nil {
		oturum, fiyatlar = ozelToplamDagit(*ozel, fiyatlar)
		tahsil = *ozel - oturum
	}
	if len(ids) > 0 {
		if !gecerliIcecekTipi(tip) {
			writeError(w, 400, "İçecek ödemesi için Nakit veya Kart seçin")
			return
		}
		_, err = tx.Exec(ctx, `UPDATE icecek_satislari i SET odeme_tipi=$1,tahsil_zamani=clock_timestamp(),
 tahsil_tutar_kurus=NULLIF(p.tutar,i.tutar_kurus)
 FROM unnest($2::bigint[],$3::bigint[]) AS p(id,tutar) WHERE i.id=p.id`, tip, ids, fiyatlar)
		if err != nil {
			writeServerError(w, 500, "İçecek tahsil edilemedi", err)
			return
		}
	}
	ok = true
	return
}

func gecerliIcecekTipi(tip string) bool { return tip == "nakit" || tip == "kredi_karti" }
