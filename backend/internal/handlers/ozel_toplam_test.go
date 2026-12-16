package handlers

import (
	"slices"
	"testing"
)

func TestOzelToplamDagit(t *testing.T) {
	for _, c := range []struct {
		ozel   int64
		fiyat  []int64
		oturum int64
		pay    []int64
	}{
		{400, []int64{100, 200}, 100, []int64{100, 200}},
		{101, []int64{100, 200}, 0, []int64{33, 68}},
		{0, []int64{100, 200}, 0, []int64{0, 0}},
		{125, nil, 125, nil},
		{3, []int64{1, 1, 1, 1}, 0, []int64{0, 1, 1, 1}},
	} {
		o, p := ozelToplamDagit(c.ozel, c.fiyat)
		if o != c.oturum || !slices.Equal(p, c.pay) {
			t.Errorf("%+v: %d %v", c, o, p)
		}
	}
}
