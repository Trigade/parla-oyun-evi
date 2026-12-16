package handlers

import (
	"slices"
	"testing"
)

func TestBakiyeleriSiraylaDus(t *testing.T) {
	for _, c := range []struct {
		k        []int64
		dakika   int64
		beklenen []int64
		asim     int64
	}{
		{[]int64{300}, 100, []int64{100}, 0},
		{[]int64{200, 200}, 250, []int64{200, 50}, 0},
		{[]int64{200, 200}, 100, []int64{100, 0}, 0},
		{[]int64{0, 20, 30}, 55, []int64{0, 20, 30}, 5},
		{nil, 10, nil, 10},
	} {
		d, a := bakiyeleriSiraylaDus(c.k, c.dakika)
		if !slices.Equal(d, c.beklenen) || a != c.asim {
			t.Errorf("%+v: %v %d", c, d, a)
		}
	}
}
