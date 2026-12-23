package reminder

import (
	"testing"
	"time"
)

func TestFollowing(t *testing.T) {
	newYork, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	friday := time.Date(2027, 3, 12, 9, 0, 0, 0, newYork)
	for _, c := range []struct {
		repeat string
		now    time.Time
		want   time.Time
	}{
		{daily, friday, time.Date(2027, 3, 13, 9, 0, 0, 0, newYork)},
		// 服务停了几天之后只补到下一次，不逐天补发；3 月 14 日进入夏令时，仍是九点。
		{daily, friday.AddDate(0, 0, 4), time.Date(2027, 3, 17, 9, 0, 0, 0, newYork)},
		{weekdays, friday, time.Date(2027, 3, 15, 9, 0, 0, 0, newYork)},
		{weekly, friday, time.Date(2027, 3, 19, 9, 0, 0, 0, newYork)},
	} {
		if got := following(friday, c.repeat, c.now); !got.Equal(c.want) {
			t.Errorf("%s：得到 %v，应为 %v", c.repeat, got, c.want)
		}
	}
}
