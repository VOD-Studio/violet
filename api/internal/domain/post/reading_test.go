package post

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestReadingMinutesRoundsUpFromOneMinute(t *testing.T) {
	for chars, minutes := range map[int]int{0: 1, 1: 1, 400: 1, 401: 2, 3200: 8} {
		assert.Equal(t, minutes, ReadingMinutes(chars), "%d 字", chars)
	}
}
