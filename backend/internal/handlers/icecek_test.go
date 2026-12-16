package handlers

import (
	"math"
	"testing"
)

func TestKalemToplami(t *testing.T) {
	for _, v := range []struct {
		f    int64
		n    int32
		want int64
		ok   bool
	}{{3500, 2, 7000, true}, {0, 1, 0, true}, {100, 0, 0, false}, {-1, 2, 0, false}, {math.MaxInt64, 2, 0, false}} {
		if got, ok := kalemToplami(v.f, v.n); got != v.want || ok != v.ok {
			t.Errorf("%+v: %d %v", v, got, ok)
		}
	}
}

func TestIcecekTipi(t *testing.T) {
	for tip, want := range map[string]bool{"": false, "paket": false, "nakit": true, "kredi_karti": true} {
		if gecerliIcecekTipi(tip) != want {
			t.Errorf("Geçersiz doğrulama: %q", tip)
		}
	}
	if icecekTipi("paket", "", true) != "" || icecekTipi("nakit", "kredi_karti", true) != "kredi_karti" || icecekTipi("nakit", "kredi_karti", false) != "nakit" {
		t.Fatal("İçecek ödeme seçimi hatalı")
	}
}
