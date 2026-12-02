package common

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestGetHeaderNavAccessImagesDefaultsToDisabled(t *testing.T) {
	OptionMapRWMutex.Lock()
	previous := OptionMap
	OptionMapRWMutex.Unlock()
	t.Cleanup(func() {
		OptionMapRWMutex.Lock()
		OptionMap = previous
		OptionMapRWMutex.Unlock()
	})

	tests := []struct {
		name   string
		raw    string
		module string
		want   HeaderNavAccess
	}{
		{"unset option keeps other modules on", "", "pricing", HeaderNavAccess{Enabled: true}},
		{"unset option keeps images off", "", "images", HeaderNavAccess{}},
		{"unparsable option keeps images off", "{", "images", HeaderNavAccess{}},
		{"module missing from the option stays off", `{"pricing":true}`, "images", HeaderNavAccess{}},
		{"missing module elsewhere stays on", `{"images":true}`, "rankings", HeaderNavAccess{Enabled: true}},
		{"explicit enable", `{"images":{"enabled":true,"requireAuth":false}}`, "images", HeaderNavAccess{Enabled: true}},
		{"explicit enable with auth", `{"images":{"enabled":true,"requireAuth":true}}`, "images", HeaderNavAccess{Enabled: true, RequireAuth: true}},
		{"enable by boolean", `{"images":true}`, "images", HeaderNavAccess{Enabled: true}},
		{"explicit disable", `{"images":{"enabled":false}}`, "images", HeaderNavAccess{}},
		{"malformed value stays off", `{"images":[1]}`, "images", HeaderNavAccess{}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			OptionMapRWMutex.Lock()
			OptionMap = map[string]string{"HeaderNavModules": test.raw}
			OptionMapRWMutex.Unlock()
			assert.Equal(t, test.want, GetHeaderNavAccess(test.module))
			assert.Equal(t, test.want.Enabled && !test.want.RequireAuth, IsHeaderNavModulePubliclyVisible(test.module))
		})
	}
}
